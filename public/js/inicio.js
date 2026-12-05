(async function () {
  const { esc, api, cartao } = window.MCS;
  await window.MCS.iniciar('inicio');
  const reduzir = matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.MCS.revelar();

  let dados;
  try {
    dados = await api('/api/inicio');
  } catch {
    document.getElementById('vitrine').hidden = true;
    document.getElementById('linhas').innerHTML = '<p class="vazio">Não foi possível carregar o catálogo agora.</p>';
    return;
  }

  // ---------- Vitrine do topo: até 4 produtos em destaque, um por categoria quando der ----------
  const comFoto = dados.destaques.filter((p) => p.imagens[0]);
  const escolhidos = [];
  // alterna começo e fim da lista de destaques para misturar categorias diferentes
  const mistura = comFoto.map((_, i) => (i % 2 ? comFoto[comFoto.length - 1 - (i >> 1)] : comFoto[i >> 1]));
  for (const p of mistura) if (escolhidos.length < 4 && !escolhidos.some((e) => e.linhaSlug === p.linhaSlug)) escolhidos.push(p);
  for (const p of comFoto) if (escolhidos.length < 4 && !escolhidos.includes(p)) escolhidos.push(p);
  const vitrine = document.getElementById('vitrine');
  if (escolhidos.length < 2) {
    vitrine.hidden = true;
    vitrine.closest('.heroi-grade').classList.add('sem-vitrine');
  } else {
    vitrine.dataset.n = escolhidos.length;
    vitrine.innerHTML = escolhidos
      .map(
        (p, i) => `<a class="vitrine-item" href="/produto/${encodeURIComponent(p.codigo)}" style="--i:${i}">
          <img src="${esc(p.imagens[0])}" alt="${esc(p.nome)}"${i === 0 ? ' fetchpriority="high"' : ''}>
          <span class="vitrine-rotulo"><b>${esc(p.linha)}</b>${esc(p.nome)}</span></a>`,
      )
      .join('');
  }

  // ---------- Categorias em mosaico (grade de 12 colunas, sem buracos para qualquer quantidade) ----------
  // Mostra as 9 maiores; com 5 ou mais, a maior ocupa 6x2 e as 4 seguintes preenchem o lado. Se sobraria
  // uma sozinha na última fileira, as duas primeiras ficam grandes e o resto fecha fileiras de 4.
  const linhas = [...dados.linhas].sort((a, b) => b.total - a.total).slice(0, 9);
  const duasGrandes = (n) => n >= 6 && (n - 5) % 4 === 1;
  const tam = (i, n) => {
    if (n < 5) return { c: (12 / [1, 1, 2, 3, 4][n]) | 0, r: n === 1 ? 2 : 1 };
    if (duasGrandes(n)) return i < 2 ? { c: 6, r: 2 } : { c: 3, r: 1 };
    if (i === 0) return { c: 6, r: 2 };
    if (i <= 4) return { c: 3, r: 1 };
    const resto = n - 5, pos = i - 5, cheias = Math.floor(resto / 4) * 4;
    return { c: pos < cheias ? 3 : 12 / (resto - cheias), r: 1 };
  };
  document.getElementById('linhas').innerHTML = linhas
    .map((l, i) => {
      const t = tam(i, linhas.length);
      const grande = linhas.length >= 5 && i === 0;
      const dupla = duasGrandes(linhas.length) && i === 1;
      return `<a class="linha-item${grande ? ' grande' : ''}${dupla ? ' dupla' : ''}" href="/catalogo?linha=${encodeURIComponent(l.slug)}" style="--c:${t.c};--r:${t.r};--i:${i}" data-revela>
        <div><strong>${esc(l.nome)}</strong></div>
        <span>${l.total} ${l.total === 1 ? 'produto' : 'produtos'}</span>
        ${l.imagem ? `<img src="${esc(l.imagem)}" alt="" loading="lazy">` : ''}
        <span class="ir" aria-hidden="true">→</span></a>`;
    })
    .join('') || '<p class="vazio">O catálogo ainda está sendo sincronizado.</p>';

  const comRevela = (html, i) => html.replace('<a class="produto"', `<a class="produto" data-revela style="--i:${i % 5}"`);
  document.getElementById('destaques').innerHTML = dados.destaques.map((p, i) => comRevela(cartao(p), i)).join('');
  if (dados.lancamentos.length) {
    document.getElementById('lancamentos-secao').hidden = false;
    document.getElementById('lancamentos').innerHTML = dados.lancamentos.slice(0, 12).map(cartao).join('');
  }
  window.MCS.revelar();

  // ---------- Números contam uma vez quando aparecem ----------
  const alvos = { 'n-produtos': dados.totalProdutos, 'n-linhas': dados.linhas.length, 'n-estoque': dados.emEstoque };
  const fixar = () => { for (const [id, v] of Object.entries(alvos)) document.getElementById(id).textContent = v; };
  if (reduzir || !('IntersectionObserver' in window)) return fixar();
  const obs = new IntersectionObserver((ents) => {
    if (!ents.some((e) => e.isIntersecting)) return;
    obs.disconnect();
    const ini = performance.now();
    const passo = (t) => {
      const k = Math.min(1, (t - ini) / 900);
      for (const [id, alvo] of Object.entries(alvos)) document.getElementById(id).textContent = Math.round(alvo * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  }, { threshold: 0.4 });
  obs.observe(document.getElementById('numeros'));
})();
