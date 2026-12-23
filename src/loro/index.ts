// Node-safe entry for the Loro collaboration plugin (`@lobehub/editor/loro`), like
// `@lobehub/editor/yjs`. It is not re-exported from the main entry: loro-crdt ships a
// wasm module that only pages editing a shared document should load. The React plugin
// lives at `@lobehub/editor/loro/react`.
export * from '../plugins/loro';
