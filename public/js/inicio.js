(async function () {
  const { esc, api, cartao } = window.MCS;
  await window.MCS.iniciar('inicio');
  const reduzir = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Lanterna de LED que acende com a rolagem ----------
  const svg = document.getElementById('lanterna-led');
  const zonas = [
    { x: 40, cor: '#ffb21a', apagada: '#4a3a1c' },
    { x: 196, cor: '#ff3b2f', apagada: '#4a2220' },
    { x: 352, cor: '#ffffff', apagada: '#3b4350' },
  ];
  let corpo = `
    <defs><filter id="brilho" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    <rect x="10" y="20" width="500" height="260" rx="26" fill="#10151c" stroke="#3a4656" stroke-width="3"/>
    <rect x="24" y="34" width="472" height="232" rx="16" fill="#171e27"/>`;
  const leds = [];
  zonas.forEach((z) => {
    corpo += `<rect x="${z.x - 6}" y="44" width="140" height="212" rx="10" fill="#0d1117" stroke="#2a3442"/>`;
    for (let lin = 0; lin < 6; lin++)
      for (let col = 0; col < 4; col++) {
        const cx = z.x + 16 + col * 34;
        const cy = 66 + lin * 34;
        leds.push({ cx, cy, z });
      }
  });
  // ordem de acendimento: por linha, de baixo para cima, passando pelas três zonas
  leds.sort((a, b) => b.cy - a.cy || a.cx - b.cx);
  corpo += leds.map((l, i) => `<circle class="led" data-i="${i}" cx="${l.cx}" cy="${l.cy}" r="11" fill="${l.z.apagada}"/>`).join('');
  corpo += `<rect x="40" y="40" width="440" height="10" rx="5" fill="#fff" opacity=".05"/>`;
  svg.innerHTML = corpo;
  const circulos = [...svg.querySelectorAll('.led')];
  const passos = [...document.querySelectorAll('#acende-passos li')];
  const trilho = document.getElementById('acende-trilho');

  function pintar(progresso) {
    const acesos = Math.round(progresso * leds.length);
    circulos.forEach((c, i) => {
      const l = leds[i];
      const ligado = i < acesos;
      c.setAttribute('fill', ligado ? l.z.cor : l.z.apagada);
      c.setAttribute('filter', ligado ? 'url(#brilho)' : '');
    });
    passos.forEach((p, i) => p.classList.toggle('ativo', progresso >= i / passos.length - 0.02));
  }

  const telaPequena = () => matchMedia('(max-width: 860px)').matches;
  if (reduzir || telaPequena()) {
    pintar(1);
  } else {
    let pedido = false;
    const aoRolar = () => {
      if (pedido) return;
      pedido = true;
      requestAnimationFrame(() => {
        pedido = false;
        const r = trilho.getBoundingClientRect();
        const total = r.height - innerHeight;
        const p = Math.min(1, Math.max(0, -r.top / (total * 0.85)));
        pintar(p);
      });
    };
    addEventListener('scroll', aoRolar, { passive: true });
    aoRolar();
  }

  // ---------- Dados ----------
  let dados;
  try {
    dados = await api('/api/inicio');
  } catch {
    document.getElementById('linhas').innerHTML = '<p class="vazio">Não foi possível carregar o catálogo agora.</p>';
    return;
  }

  const apEl = document.getElementById('aplicacoes');
  apEl.innerHTML = dados.aplicacoes.length
    ? dados.aplicacoes.slice(0, 14).map((a) => `<a class="chip" href="/catalogo?aplicacao=${encodeURIComponent(a.slug)}">${esc(a.nome)}<b>${a.total}</b></a>`).join('')
    : '<span class="muted">As aplicações aparecem aqui assim que forem preenchidas no painel.</span>';

  document.getElementById('linhas').innerHTML = dados.linhas
    .map(
      (l) => `<a class="linha-item" href="/catalogo?linha=${encodeURIComponent(l.slug)}">
        ${l.imagem ? `<img src="${esc(l.imagem)}" alt="" loading="lazy">` : '<span></span>'}
        <div><strong>${esc(l.nome)}</strong><span>${l.total} ${l.total === 1 ? 'item' : 'itens'}</span></div></a>`,
    )
    .join('') || '<p class="vazio">O catálogo ainda está sendo sincronizado.</p>';

  document.getElementById('destaques').innerHTML = dados.destaques.map(cartao).join('');
  if (dados.lancamentos.length) {
    document.getElementById('lancamentos-secao').hidden = false;
    document.getElementById('lancamentos').innerHTML = dados.lancamentos.slice(0, 4).map(cartao).join('');
  }

  // Números contam uma vez quando aparecem
  const alvos = { 'n-produtos': dados.totalProdutos, 'n-linhas': dados.linhas.length, 'n-aplicacoes': dados.aplicacoes.length };
  const contar = () => {
    for (const [id, alvo] of Object.entries(alvos)) {
      const el = document.getElementById(id);
      if (reduzir) { el.textContent = alvo; continue; }
      const ini = performance.now();
      const passo = (t) => {
        const k = Math.min(1, (t - ini) / 900);
        el.textContent = Math.round(alvo * (1 - Math.pow(1 - k, 3)));
        if (k < 1) requestAnimationFrame(passo);
      };
      requestAnimationFrame(passo);
    }
  };
  const obs = new IntersectionObserver((ents) => {
    if (ents.some((e) => e.isIntersecting)) { contar(); obs.disconnect(); }
  }, { threshold: 0.4 });
  obs.observe(document.getElementById('numeros'));
  setTimeout(() => { if (document.getElementById('n-produtos').textContent === '0' && dados.totalProdutos) { obs.disconnect(); for (const [id, v] of Object.entries(alvos)) document.getElementById(id).textContent = v; } }, 4000);
})();
