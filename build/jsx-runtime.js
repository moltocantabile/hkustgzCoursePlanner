// React Flow's UMD build expects the React JSX runtime on window.
function jsx(type, props, key){
  return React.createElement(type, key == null ? props : { ...props, key });
}
window.jsxRuntime = { Fragment: React.Fragment, jsx, jsxs: jsx };
