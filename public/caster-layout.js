(() => {
  const { body } = document;
  const parentOrigin = body.dataset.parentOrigin;
  let previousHeight = 0;

  new ResizeObserver(() => {
    const height = Math.ceil(body.getBoundingClientRect().height);
    if (height < 100 || height === previousHeight) return;
    previousHeight = height;
    window.parent.postMessage({ type: 'masjiomar:caster-size', height }, parentOrigin);
  }).observe(body);
})();
