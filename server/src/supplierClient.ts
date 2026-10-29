// Клиент HTTP-сервиса поставщика: забирает прайс-лист по сети.
// Таймаут обязателен (иначе зависший сервер останавливает загрузку навсегда), повторы - с
// нарастающей паузой, после последней попытки - собственная ошибка SupplierError.
// fetch и sleep передаются параметрами: в тестах подставляются заглушки без сети и ожидания.

export class SupplierError extends Error {}

export interface SupplierOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  retries?: number;
  pauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export class SupplierClient {
  private readonly fetch: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly pauseMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly url: string, opts: SupplierOptions = {}) {
    this.fetch = opts.fetch ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? 5000;
    this.retries = opts.retries ?? 3;
    this.pauseMs = opts.pauseMs ?? 1000;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  async priceList(): Promise<string> {
    let last: unknown;
    for (let attempt = 1; attempt <= this.retries; attempt++) {
      try {
        const res = await this.fetch(this.url, { signal: AbortSignal.timeout(this.timeoutMs) });
        // 4xx - ошибка запроса, повтор не поможет; 5xx - сбой сервера, можно повторить
        if (res.status >= 400 && res.status < 500) throw new SupplierError(`поставщик ответил ${res.status}`);
        if (!res.ok) throw new Error(`поставщик ответил ${res.status}`);
        return await res.text();
      } catch (err) {
        if (err instanceof SupplierError) throw err;
        last = err;
        if (attempt < this.retries) await this.sleep(this.pauseMs * attempt);
      }
    }
    throw new SupplierError(`прайс-лист не получен после ${this.retries} попыток: ${(last as Error)?.message ?? last}`);
  }
}
