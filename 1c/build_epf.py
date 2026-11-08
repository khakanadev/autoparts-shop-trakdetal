"""Сборка внешней обработки 1С «Синхронизация с сайтом ТракДеталь» (SyncTrakdetal.epf) без конфигуратора.

Обработка .epf - контейнер 1С: внутри описание объекта, формы и тексты модулей (сжаты deflate).
Скрипт берёт готовую обработку с формой и одной кнопкой (template.epf), подставляет текст модуля
формы из sync_form_module.bsl, меняет имя, синоним и заголовок кнопки и записывает новый файл.
Запуск: python3 -I 1c/build_epf.py  (результат: 1c/SyncTrakdetal.epf)
"""
import struct
import sys
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
TEMPLATE = HERE / "template.epf"
MODULE = HERE / "sync_form_module.bsl"
OUT = HERE / "SyncTrakdetal.epf"

PROCESSOR = "fef183bf-b43b-41fd-8001-2ed65948bf58"   # описание обработки (имя, синоним)
MAIN_FORM = "050dcf33-92d7-4699-8a56-cd79538cea9b"   # основная форма: кнопка и модуль
OLD_FORM = "e7ce198b-ab2f-4660-bdb2-0b4f0bd2da44"    # вторая форма шаблона - модуль заменяется заглушкой

STUB = """// Форма не используется. Синхронизация - в основной форме обработки.

&НаКлиенте
Процедура ИмпортироватьИзJson(Команда)
	Сообщить("Эта форма не используется: откройте основную форму обработки.");
КонецПроцедуры
"""


# ---------- контейнер 1С ----------

def read_block(d: bytes, off: int) -> bytes:
    doc_len = int(d[off + 2:off + 10], 16)
    out = bytearray()
    while True:
        h = d[off:off + 31]
        assert h[:2] == b"\r\n", f"нет заголовка блока по смещению {off}"
        blen, nxt = int(h[11:19], 16), int(h[20:28], 16)
        out += d[off + 31:off + 31 + blen]
        if nxt == 0x7FFFFFFF:
            return bytes(out[:doc_len])
        off = nxt


def parse(d: bytes):
    assert struct.unpack("<i", d[:4])[0] == 0x7FFFFFFF, "это не контейнер 1С"
    toc = read_block(d, 16)
    entries = []
    for i in range(0, len(toc) - 11, 12):
        ha, da, _ = struct.unpack("<iii", toc[i:i + 12])
        if ha == 0x7FFFFFFF:
            continue
        hdr = read_block(d, ha)
        name = hdr[20:].decode("utf-16le").split("\x00")[0]
        entries.append([name, hdr, read_block(d, da)])
    return d[:16], entries


def block(data: bytes, minsize: int = 0) -> bytes:
    size = max(len(data), minsize)
    return b"\r\n%08x %08x 7fffffff \r\n" % (len(data), size) + data + b"\x00" * (size - len(data))


def build(head: bytes, entries) -> bytes:
    tocsize = max(12 * len(entries), 512)
    off = 16 + 31 + tocsize
    body, toc = b"", b""
    for _name, hdr, data in entries:
        ha = off + len(body)
        body += block(hdr)
        da = off + len(body)
        body += block(data, 512)
        toc += struct.pack("<iii", ha, da, 0x7FFFFFFF)
    return head + block(toc, tocsize) + body


def inflate(b: bytes) -> str:
    return zlib.decompress(b, -15).decode("utf-8-sig")


def deflate(text: str) -> bytes:
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    return c.compress(("﻿" + text).encode("utf-8")) + c.flush()


# ---------- текст модуля внутри файла формы ----------

def module_span(form: str) -> tuple[int, int]:
    """Позиции строкового литерала с текстом модуля: он начинается с комментария "//"."""
    start = form.index('"//')
    i = start + 1
    while True:
        j = form.index('"', i)
        if form[j:j + 2] == '""':     # кавычка внутри строки записывается дважды
            i = j + 2
            continue
        return start, j + 1


def put_module(form: str, module: str) -> str:
    assert module.lstrip().startswith("//"), "модуль должен начинаться с комментария"
    # строки модуля внутри формы разделены одиночным CR - так их хранит сама 1С
    module = module.replace("\r\n", "\n").replace("\n", "\r")
    a, b = module_span(form)
    return form[:a] + '"' + module.replace('"', '""') + '"' + form[b:]


def get_module(form: str) -> str:
    a, b = module_span(form)
    return form[a + 1:b - 1].replace('""', '"').replace("\r", "\n")


def replace_once(text: str, old: str, new: str) -> str:
    assert text.count(old) == 1, f"в шаблоне ожидалась одна строка {old!r}, найдено {text.count(old)}"
    return text.replace(old, new)


def main() -> None:
    module = MODULE.read_text(encoding="utf-8")
    head, entries = parse(TEMPLATE.read_bytes())
    for e in entries:
        name = e[0]
        if name == PROCESSOR:
            t = inflate(e[2])
            t = replace_once(t, '"ExportCatalog"', '"SyncTrakdetal"')
            t = replace_once(t, '{1,"ru","Выгрузка каталога ООО Тракдеталь"}', '{1,"ru","Синхронизация с сайтом ТракДеталь"}')
            e[2] = deflate(t)
        elif name == MAIN_FORM:
            t = replace_once(inflate(e[2]), '{1,"ru","Выгрузить на сайт"}', '{1,"ru","Синхронизация с сайтом"}')
            e[2] = deflate(t)
        elif name == MAIN_FORM + ".0":
            t = put_module(inflate(e[2]), module)
            # заголовок кнопки и команды, подсказка команды
            assert t.count('{"ru","ВыгрузитьНаСайт"}') == 2, "в шаблоне ожидались два заголовка кнопки"
            t = t.replace('{"ru","ВыгрузитьНаСайт"}', '{"ru","Запустить / остановить синхронизацию"}')
            t = replace_once(t, '{"ru","Выгрузить на сайт"}', '{"ru","Обмен товарами с сайтом каждые 5 секунд, пока открыта форма"}')
            e[2] = deflate(t)
        elif name == OLD_FORM + ".0":
            e[2] = deflate(put_module(inflate(e[2]), STUB))

    data = build(head, entries)

    # проверка: собранный файл читается, модуль в нём совпадает с исходником
    _, check = parse(data)
    forms = {n: inflate(d) for n, _h, d in check}
    assert get_module(forms[MAIN_FORM + ".0"]) == module.replace("\r\n", "\n")
    assert '"SyncTrakdetal"' in forms[PROCESSOR]

    OUT.write_bytes(data)
    print(f"{OUT.name}: {len(data)} байт, модуль {module.count(chr(10))} строк")


if __name__ == "__main__":
    sys.exit(main())
