(async function () {
  const { esc, api, cartao, linkZap } = window.MCS;
  await window.MCS.iniciar('catalogo');
  const codigo = decodeURIComponent(location.pathname.split('/').pop() || '');
  const alvo = document.getElementById('produto');

  let r;
  try {
    r = await api(`/api/produtos/${encodeURIComponent(codigo)}`);
  } catch (e) {
    alvo.innerHTML = `<div class="vazio" style="grid-column:1/-1;margin:40px 0"><h2 style="margin-bottom:8px">Produto não encontrado</h2>
      <p class="muted">O código ${esc(codigo)} não está no catálogo. Ele pode ter saído de linha.</p>
      <a class="btn btn-escuro" href="/catalogo?q=${encodeURIComponent(codigo)}">Buscar parecidos</a></div>`;
    return;
  }
  const p = r.produto;
  document.title = `${p.nome} · Cód. ${p.codigo} · MCS`;

  const imgs = p.imagens.length ? p.imagens : [];
  const d = p.disponibilidade;
  const zap = linkZap(`Olá! Tenho interesse no produto ${p.codigo} (${p.nome}).`);

  alvo.innerHTML = `
    <div class="galeria">
      <div class="galeria-principal">${imgs[0] ? `<img id="foto" src="${esc(imgs[0])}" alt="${esc(p.nome)}">` : '<span class="muted">Foto em breve</span>'}</div>
      ${imgs.length > 1 ? `<div class="miniaturas">${imgs.map((src, i) => `<button type="button" data-src="${esc(src)}" aria-pressed="${i === 0}" aria-label="Foto ${i + 1}"><img src="${esc(src)}" alt=""></button>`).join('')}</div>` : ''}
    </div>
    <div class="info">
      <div class="trilha" style="color:var(--tinta-3)"><a href="/catalogo" style="color:inherit">Catálogo</a> / <a href="/catalogo?linha=${encodeURIComponent(p.linhaSlug)}" style="color:inherit">${esc(p.linha)}</a></div>
      <h1>${esc(p.nome)}</h1>
      <div class="produto-codigo" style="font-size:.95rem">Código MCS ${esc(p.codigo)}${p.codigosOriginais.length ? ` · Ref. ${esc(p.codigosOriginais.join(', '))}` : ''}</div>
      ${p.resumo ? `<p style="margin-top:14px">${esc(p.resumo)}</p>` : ''}
      <div class="caixa-preco">
        <div class="linha">
          <span class="disp disp-${d.faixa}">${esc(d.rotulo)}${d.quantidade != null ? `: ${d.quantidade} un.` : ''}</span>
          ${p.multiploVenda > 1 ? `<span class="muted">Caixa com ${p.multiploVenda} un.</span>` : ''}
        </div>
        ${d.desatualizado ? '<div class="aviso-velho">A disponibilidade será confirmada no pedido.</div>' : ''}
        <div class="linha">
          <span>Vendemos para pessoa física e para empresa. Consulte o preço pelo WhatsApp ou faça o seu cadastro. Empresas têm tabela de atacado.</span>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          ${zap ? `<a class="btn btn-faixa" href="${zap}" target="_blank" rel="noopener">Comprar pelo WhatsApp</a>` : ''}
          <a class="btn ${zap ? 'btn-escuro' : 'btn-faixa'}" href="/cadastro">Criar cadastro</a>
        </div>
      </div>
      ${p.aplicacoes.length ? `<h2 style="font-size:1.1rem;margin:22px 0 10px">Aplicações</h2>
        <div class="chips">${p.aplicacoes.map((a) => `<a class="chip" href="/catalogo?aplicacao=${encodeURIComponent(a.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))}">${esc(a)}</a>`).join('')}</div>` : ''}
      <h2 style="font-size:1.1rem;margin:22px 0 10px">Ficha técnica</h2>
      <table class="ficha"><tbody>${p.ficha.map((f) => `<tr><th scope="row">${esc(f.rotulo)}</th><td>${esc(f.valor)}</td></tr>`).join('')}</tbody></table>
      ${p.descricao ? `<h2 style="font-size:1.1rem;margin:22px 0 10px">Descrição</h2><div class="descricao-longa">${esc(p.descricao)}</div>` : ''}
    </div>`;

  alvo.querySelector('.miniaturas')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-src]');
    if (!b) return;
    document.getElementById('foto').src = b.dataset.src;
    alvo.querySelectorAll('.miniaturas button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });

  if (r.relacionados.length) {
    document.getElementById('relacionados-secao').hidden = false;
    document.getElementById('relacionados').innerHTML = r.relacionados.slice(0, 4).map(cartao).join('');
  }
})();
