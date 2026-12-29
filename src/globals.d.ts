// UMD globals loaded from local script tags (see build/template.html).
// The app bundle references these instead of npm-importing React.
declare const React: any;
declare const ReactDOM: any;

interface Window {
  React: any;
  ReactDOM: any;
  ReactFlow: any;
  jsxRuntime?: any;
}

declare const HKUST_SSO_CLIENT_ID: string;
