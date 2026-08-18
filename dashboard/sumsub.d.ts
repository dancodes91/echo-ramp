declare module '@sumsub/websdk' {
  interface SnsWebSdkInstance {
    launch(selector: string): void;
  }

  interface SnsWebSdkBuilder {
    withConf(conf: Record<string, unknown>): SnsWebSdkBuilder;
    withOptions(options: Record<string, unknown>): SnsWebSdkBuilder;
    on(event: string, handler: (payload: Record<string, unknown>) => void): SnsWebSdkBuilder;
    build(): SnsWebSdkInstance;
  }

  const snsWebSdk: {
    init(token: string, refresh: () => Promise<string>): SnsWebSdkBuilder;
  };

  export default snsWebSdk;
}
