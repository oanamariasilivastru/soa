// esbuild bundles .css files as plain text (loader: { '.css': 'text' }).
declare module '*.css' {
  const css: string;
  export default css;
}
