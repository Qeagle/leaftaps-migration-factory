/**
 * Per-scenario store for values one step produces and a later step consumes
 * (a created entity id, a captured network response). A fresh instance is
 * created for every test, so nothing leaks between scenarios. Reading a key
 * no earlier step has set fails explicitly rather than returning undefined.
 */
export class ScenarioContext<TState extends object = Record<string, unknown>> {
  private readonly values = new Map<keyof TState, unknown>();

  set<K extends keyof TState>(key: K, value: TState[K]): void {
    this.values.set(key, value);
  }

  get<K extends keyof TState>(key: K): TState[K] {
    if (!this.values.has(key)) {
      throw new Error(`Scenario context has no value for "${String(key)}" — an earlier step must set it first.`);
    }
    return this.values.get(key) as TState[K];
  }

  has<K extends keyof TState>(key: K): boolean {
    return this.values.has(key);
  }
}
