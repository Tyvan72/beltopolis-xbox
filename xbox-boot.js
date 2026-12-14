/* Beltopolis — Xbox / TV edition boot (runs before game.js).
   Flags (URL query or window.BELTO_XBOX before this file):
     unlock=free  (default) whole game playable, store hidden — like the web build
     unlock=store real store gate: Ascension 2+ needs the one-time unlock, bought through window.BeltoStore
                  (the packaged Xbox app's host injects it; see packaging/README.md)
     unlock=mock  same gate with a fake store that always succeeds (testing only)
     ui=1.2       extra UI scale multiplier */
(function(){
  'use strict';
  var X = window.BELTO_XBOX = Object.assign({ unlock: 'free', ui: 1 }, window.BELTO_XBOX || {});
  try { var q = new URLSearchParams(location.search);
    if (q.get('unlock')) X.unlock = q.get('unlock');
    if (q.get('ui')) X.ui = Math.max(0.6, Math.min(2, parseFloat(q.get('ui')) || 1));
  } catch(e){}
  var html = document.documentElement; html.classList.add('xbox');
  // Edge on Xbox: hand the controller to the page (no mouse-pointer emulation, B is not browser Back).
  try { navigator.gamepadInputEmulation = 'gamepad'; } catch(e){}
  // 10-foot UI: lay the page out at 1280x720 and scale it to the screen (1.5x on a 1080p TV).
  function tvZoom(){
    var z = Math.min(innerWidth / 1280, innerHeight / 720);
    z = Math.max(1, Math.min(3, z)) * (X.ui || 1);
    if (String(X.zoom) !== String(z)){ X.zoom = z; html.style.zoom = z; }
  }
  X.tvZoom = tvZoom; tvZoom();
  addEventListener('resize', tvZoom, true);

  // ---- store adapter (only when the unlock flag asks for it) ----
  function mkMock(){
    var KEY = 'beltoxbox_mock_owned';
    var owned = function(){ try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch(e){ return []; } };
    var listeners = {};
    return {
      configure: async function(){}, addListener: function(n, f){ listeners[n] = f; },
      getProducts: async function(o){ return { products: (o.productIdentifiers || []).filter(function(id){ return /ascensions$/.test(id); }).map(function(id){ return { identifier: id, priceString: '$1.99' }; }) }; },
      getUnfinishedTransactions: async function(){ return { transactions: [] }; },
      getPurchases: async function(){ return { purchases: owned().map(function(id){ return { productIdentifier: id }; }) }; },
      purchaseProduct: async function(o){ var l = owned(); if (l.indexOf(o.productIdentifier) < 0) l.push(o.productIdentifier); localStorage.setItem(KEY, JSON.stringify(l)); return { productIdentifier: o.productIdentifier, transactionId: 'mock-' + Date.now() }; },
      restorePurchases: async function(){}, finishTransaction: async function(){}
    };
  }
  // Packaged app bridge: the native host (WebView2 / UWP wrapper) answers {type:'belto-store', id, op, args}
  // with {type:'belto-store', id, ok, result|error}, using Windows.Services.Store.StoreContext.
  function mkBridge(){
    var wv = window.chrome && window.chrome.webview; if (!wv) return null;
    var n = 0, wait = {};
    wv.addEventListener('message', function(e){ var m = e.data; if (!m || m.type !== 'belto-store' || !wait[m.id]) return; var w = wait[m.id]; delete wait[m.id]; m.ok ? w.res(m.result) : w.rej(new Error(m.error || 'store error')); });
    var call = function(op, args){ return new Promise(function(res, rej){ var id = ++n; wait[id] = { res: res, rej: rej }; wv.postMessage({ type: 'belto-store', id: id, op: op, args: args || {} }); }); };
    return {
      configure: async function(){}, addListener: function(){},
      getProducts: function(o){ return call('getProducts', o); },
      getUnfinishedTransactions: async function(){ return { transactions: [] }; },
      getPurchases: function(o){ return call('getPurchases', o); },
      purchaseProduct: function(o){ return call('purchase', o); },
      restorePurchases: function(){ return call('restore'); },
      finishTransaction: async function(){}
    };
  }
  if (X.unlock === 'mock') window.BeltoStore = mkMock();
  else if (X.unlock === 'store') window.BeltoStore = mkBridge() || null;
  X.storeName = 'Microsoft Store';
})();
