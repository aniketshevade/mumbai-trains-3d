/* One pool worker: runs an exported function of any module. The function returns a value, or { value, transfer: [buffers] }. */
onmessage = async ({ data: { id, url, fn, args } }) => {
  try {
    const m = await import(url), r = await m[fn](...args), t = r && r.transfer;
    postMessage({ id, value: t ? r.value : r }, t || []);
  } catch (err) { postMessage({ id, err: String(err && err.stack || err) }); }
};
