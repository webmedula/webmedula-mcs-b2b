(async function () {
  const { esc, api, cartao, ic, dinheiro } = window.MCS;
  await window.MCS.iniciar('inicio');
  const reduzir = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = (id) => document.getElementById(id);
  // Faixa de garantias logo abaixo do banner.
  el('garantias').innerHTML = [
    ['factory', 'Direto da fábrica', 'Sem intermediário no caminho'],
    ['users-three', 'Para você e para empresas', 'Varejo e atacado com CNPJ'],
    ['package', 'Estoque atualizado', 'Lido do nosso sistema todo dia'],
    ['chat-circle-dots', 'Atendimento de verdade', 'Suporte e vendas pelo WhatsApp'],
  ].map(([i, t, s]) => `<li>${ic(i)}<span><strong>${t}</strong>${s}</span></li>`).join('');
  window.MCS.revelar();

  let dados;
  try {
    dados = await api('/api/inicio');
  } catch {
    el('banner').innerHTML = '<p class="vazio">Não foi possível carregar o catálogo agora.</p>';
    return;
  }

  // Um produto com foto por departamento, alternando começo e fim da lista de destaques.
  const comFoto = dados.destaques.filter((p) => p.imagens[0]);
  const mistura = comFoto.map((_, i) => (i % 2 ? comFoto[comFoto.length - 1 - (i >> 1)] : comFoto[i >> 1]));
  const umPorLinha = [];
  for (const p of mistura) if (!umPorLinha.some((e) => e.linhaSlug === p.linhaSlug)) umPorLinha.push(p);

  // ---------- Banner principal: carrossel com até 4 destaques (v45: o segundo é o Pedido rápido) ----------
  const slides = umPorLinha.slice(0, 3);
  const naLista = comFoto.filter((p) => p.preco != null && p.compravel && !slides.includes(p)).slice(0, 3);
  if (window.MCS.site?.loja?.ligada && naLista.length === 3) slides.splice(1, 0, { pedido: true });
  else if (umPorLinha[3]) slides.push(umPorLinha[3]);
  const atacado = window.MCS.site?.loja?.atacado;
  const slidePedido = (i) => `<div class="banner-slide tom-${i % 3}" role="group" aria-label="${i + 1} de ${slides.length}" inert>
          <div class="banner-texto">
            <span class="banner-sobre">Pedido rápido</span>
            <h2>Vai levar vários itens? Monte tudo numa lista</h2>
            <p>${atacado?.ligado ? `Com CNPJ ativo, preço de atacado a partir de ${Number(atacado.minimo) || 5} unidades do mesmo produto, nos itens participantes.` : 'Todos os produtos numa página só: escolha as quantidades e feche o pedido.'}</p>
            <a class="btn btn-faixa" href="/catalogo-online">Montar meu pedido <span class="seta-btn" aria-hidden="true">→</span></a>
          </div>
          <div class="banner-foto"><ul class="banner-lista">${naLista.map((p) => `<li><img src="${esc(p.imagens[0])}" alt="" loading="lazy"><span>${esc(p.nome)}</span><b>${dinheiro(p.preco)}</b></li>`).join('')}</ul></div>
        </div>`;
  const banner = el('banner');
  if (!slides.length) {
    banner.innerHTML = `<div class="banner-slide ativo tom-0"><div class="banner-texto">
      <span class="banner-sobre">Direto da fábrica</span><h1>Para você e para a sua empresa</h1>
      <p>O catálogo está sendo sincronizado. Volte em alguns minutos.</p>
      <a class="btn btn-faixa" href="/cadastro">Criar cadastro</a></div></div>`;
  } else {
    const T = slides.length > 1 ? 'h2' : 'h1';
    banner.innerHTML =
      slides
        .map(
          (p, i) => p.pedido ? slidePedido(i) : `<div class="banner-slide tom-${i % 3}${i === 0 ? ' ativo' : ''}" role="group" aria-label="${i + 1} de ${slides.length}"${i ? ' inert' : ''}>
          <div class="banner-texto">
            <span class="banner-sobre">${esc(p.linha)}</span>
            <${i === 0 ? 'h1' : T}>${esc(p.nome)}</${i === 0 ? 'h1' : T}>
            ${p.resumo ? `<p>${esc(p.resumo)}</p>` : ''}
            <a class="btn btn-faixa" href="/produto/${encodeURIComponent(p.codigo)}">Ver produto <span class="seta-btn" aria-hidden="true">→</span></a>
          </div>
          <div class="banner-foto"><img src="${esc(p.imagens[0])}" alt=""${i === 0 ? ' fetchpriority="high"' : ' loading="lazy"'}></div>
        </div>`,
        )
        .join('') +
      (slides.length > 1
        ? `<button class="banner-seta ant" aria-label="Destaque anterior">‹</button><button class="banner-seta prox" aria-label="Próximo destaque">›</button>
           <div class="banner-pontos">${slides.map((_, i) => `<button aria-label="Ir para o destaque ${i + 1}"${i === 0 ? ' aria-current="true"' : ''}></button>`).join('')}</div>`
        : '');
    if (slides.length > 1) {
      const ss = [...banner.querySelectorAll('.banner-slide')];
      const pts = [...banner.querySelectorAll('.banner-pontos button')];
      let atual = 0;
      let timer = null;
      const ir = (n) => {
        atual = (n + ss.length) % ss.length;
        ss.forEach((s, i) => { s.classList.toggle('ativo', i === atual); s.toggleAttribute('inert', i !== atual); });
        pts.forEach((b, i) => (i === atual ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
      };
      const tocar = () => { if (!reduzir) { clearInterval(timer); timer = setInterval(() => ir(atual + 1), 6000); } };
      banner.querySelector('.ant').addEventListener('click', () => { ir(atual - 1); tocar(); });
      banner.querySelector('.prox').addEventListener('click', () => { ir(atual + 1); tocar(); });
      pts.forEach((b, i) => b.addEventListener('click', () => { ir(i); tocar(); }));
      banner.addEventListener('mouseenter', () => clearInterval(timer));
      banner.addEventListener('mouseleave', tocar);
      banner.addEventListener('focusin', () => clearInterval(timer));
      tocar();
    }
  }

  // ---------- Banners de departamento: os 2 maiores em destaque, os demais numa faixa ----------
  const linhas = [...dados.linhas].sort((a, b) => b.total - a.total);
  const grandes = linhas.filter((l) => l.imagem).slice(0, 2);
  el('tiles').innerHTML = grandes
    .map(
      (l, i) => `<a class="tile" href="/catalogo?linha=${encodeURIComponent(l.slug)}" data-revela style="--i:${i}">
        <div class="tile-texto"><span>${l.total} ${l.total === 1 ? 'produto' : 'produtos'}</span><strong>${esc(l.nome)}</strong><em class="btn btn-claro btn-pilula btn-pequeno">Ver produtos</em></div>
        <div class="tile-foto"><img src="${esc(l.imagem)}" alt="" loading="lazy"></div></a>`,
    )
    .join('');
  if (grandes.length < 2) el('tiles').classList.add('um');
  const resto = linhas.filter((l) => !grandes.includes(l));
  el('cat-faixa').innerHTML = resto
    .map(
      (l) => `<a class="cat" href="/catalogo?linha=${encodeURIComponent(l.slug)}">
        <span class="cat-foto">${l.imagem ? `<img src="${esc(l.imagem)}" alt="" loading="lazy">` : ''}</span>
        <strong>${esc(l.nome)}</strong><span>${l.total} ${l.total === 1 ? 'produto' : 'produtos'}</span></a>`,
    )
    .join('');
  if (!resto.length) el('cat-faixa').hidden = true;

  // ---------- Vitrine com abas ----------
  const listas = { destaques: dados.destaques, lancamentos: dados.lancamentos, estoque: null };
  const abas = [...document.querySelectorAll('#abas [role=tab]')];
  if (!dados.lancamentos.length) abas.find((b) => b.dataset.aba === 'lancamentos').hidden = true;
  async function mostrar(aba) {
    abas.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.aba === aba)));
    const alvo = el('vitrine-produtos');
    if (aba === 'estoque' && !listas.estoque) {
      alvo.setAttribute('aria-busy', 'true');
      listas.estoque = await api('/api/catalogo?estoque=1&porPagina=8').then((r) => r.itens).catch(() => []);
      alvo.removeAttribute('aria-busy');
    }
    const itens = (listas[aba] || []).slice(0, 8);
    alvo.classList.remove('entra');
    void alvo.offsetWidth;
    alvo.classList.add('entra');
    alvo.innerHTML = itens.length ? itens.map(cartao).join('') : '<p class="vazio" style="grid-column:1/-1">Nada por aqui ainda.</p>';
  }
  abas.forEach((b) => b.addEventListener('click', () => mostrar(b.dataset.aba)));
  mostrar('destaques');

  // Fotos da faixa escura: dois produtos de departamentos diferentes dos banners
  const promo = umPorLinha.slice(-2);
  ['foto-voce', 'foto-empresa'].forEach((id, i) => {
    const p = promo[i];
    if (p) el(id).innerHTML = `<img src="${esc(p.imagens[0])}" alt="" loading="lazy">`;
    else el(id).hidden = true;
  });

  window.MCS.revelar();

  // ---------- Números contam uma vez quando aparecem ----------
  const alvos = { 'n-produtos': dados.totalProdutos, 'n-linhas': dados.linhas.length, 'n-estoque': dados.emEstoque };
  const fixar = () => { for (const [id, v] of Object.entries(alvos)) el(id).textContent = v; };
  if (reduzir || !('IntersectionObserver' in window)) return fixar();
  const obs = new IntersectionObserver((ents) => {
    if (!ents.some((e) => e.isIntersecting)) return;
    obs.disconnect();
    const ini = performance.now();
    const passo = (t) => {
      const k = Math.min(1, (t - ini) / 900);
      for (const [id, alvo] of Object.entries(alvos)) el(id).textContent = Math.round(alvo * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  }, { threshold: 0.4 });
  obs.observe(el('numeros'));
})();
