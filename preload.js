const { contextBridge, ipcRenderer, webFrame } = require('electron');
const call = ch => (...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('api', {
  storeGet: call('store:get'), storeSet: call('store:set'), screen: call('screen:get'),
  secretList: call('secret:list'), secretSet: call('secret:set'),
  http: call('http'), helper: call('helper'), sys: call('sys'), open: call('open'), icon: call('icon'),
  recent: call('recent'), pick: call('pick'), images: call('images'), ai: call('ai'), dock: call('dock'), info: call('info'), taskbarPins: call('taskbarPins'), thumbs: call('thumbs'),
  updateCheck: call('update:check'), updateInstall: call('update:install'),
  // frees what a closed panel or menu used: Blink caches, decoded images, V8 garbage (Electron also signals memory pressure)
  purge: () => webFrame.clearCache(),
  on: (ch, fn) => { if (['tick', 'blur', 'windows', 'saver', 'update', 'store', 'fullscreen', 'hover'].includes(ch)) ipcRenderer.on(ch, (_, d) => fn(d)); },
});
