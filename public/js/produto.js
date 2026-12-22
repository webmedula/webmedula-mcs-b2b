(async function () {
  const { esc, api, cartao, linkZap, ic, dinheiro, carrinho } = window.MCS;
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

  const loja = window.MCS.site?.loja?.ligada;
  const linhaDisp = `<div class="linha">
          <span class="disp disp-${d.faixa}">${esc(d.rotulo)}${d.quantidade != null ? `: ${d.quantidade} un.` : ''}</span>
          ${p.multiploVenda > 1 ? `<span class="muted">Vendido em caixa com ${p.multiploVenda} un.</span>` : ''}
        </div>`;

  function caixaCompra() {
    // 1) Loja ligada, com preço e estoque: compra direta.
    if (loja && p.compravel && p.preco != null) {
      return `<div class="caixa-preco">
        ${p.precoDe ? `<div class="preco-de"><span class="tag-oferta">${esc(p.seloPreco || 'Oferta')}</span> de <s>${dinheiro(p.precoDe)}</s> por</div>` : ''}
        <div class="preco-grande">${dinheiro(p.preco)}<small>${p.multiploVenda > 1 ? 'a unidade' : 'no cartão'}</small></div>
        ${p.precoPix ? `<div class="preco-pix"><strong>${dinheiro(p.precoPix)}</strong> no Pix</div>` : ''}
        ${linhaDisp}
        <div class="compra-linha">
          <div class="qtd" role="group" aria-label="Quantidade">
            <button type="button" data-q="-1" aria-label="Diminuir">−</button>
            <input id="qtd" inputmode="numeric" value="${p.multiploVenda}" aria-label="Quantidade">
            <button type="button" data-q="1" aria-label="Aumentar">+</button>
          </div>
          <button type="button" class="btn btn-faixa btn-grande" id="por">${ic('shopping-cart')}Adicionar ao carrinho</button>
        </div>
        <div id="por-msg" role="status"></div>
        <ul class="caixa-preco-lista">
          <li>${ic('shield-check')}Pagamento seguro pelo Mercado Pago: Pix ou cartão</li>
          <li>${ic('truck')}Frete calculado no carrinho, pelo seu CEP</li>
          ${zap ? `<li>${ic('whatsapp-logo')}<a href="${zap}" target="_blank" rel="noopener">Dúvidas? Fale com a gente no WhatsApp</a></li>` : ''}
        </ul>
      </div>`;
    }
    // 2) Loja ligada, sem estoque (ou ainda sem preço): pedido de encomenda.
    if (loja) {
      return `<div class="caixa-preco">
        <div class="linha"><span class="disp disp-consulta">Sem estoque no momento</span></div>
        <p class="caixa-preco-texto"><strong>Quer este produto? Peça por encomenda.</strong><br>Diga quantas unidades você precisa. Nossa equipe confirma o prazo e o valor com você antes de qualquer pagamento.</p>
        <form id="encomenda" novalidate>
          <div id="enc-msg"></div>
          <div class="duas">
            <div class="campo"><label for="enc-nome">Seu nome</label><input id="enc-nome" name="nome" autocomplete="name" required></div>
            <div class="campo"><label for="enc-telefone">Telefone ou WhatsApp</label><input id="enc-telefone" name="telefone" type="tel" autocomplete="tel" placeholder="(00) 00000-0000" required></div>
            <div class="campo"><label for="enc-qtd">Quantidade</label><input id="enc-qtd" name="quantidade" inputmode="numeric" value="${p.multiploVenda}" required></div>
            <div class="campo"><label for="enc-email">E-mail <span class="muted">(opcional)</span></label><input id="enc-email" name="email" type="email" autocomplete="email"></div>
          </div>
          <div class="campo"><label for="enc-msg-txt">Recado <span class="muted">(opcional)</span></label><textarea id="enc-msg-txt" name="mensagem" rows="2" placeholder="Para quando você precisa, cidade de entrega…"></textarea></div>
          <input class="isca" name="site" tabindex="-1" autocomplete="off" aria-hidden="true">
          <div class="caixa-preco-acoes">
            <button class="btn btn-faixa btn-grande" type="submit" id="enc-enviar">${ic('package')}Solicitar encomenda</button>
            ${zap ? `<a class="btn btn-linha btn-grande" href="${zap}" target="_blank" rel="noopener">${ic('whatsapp-logo')}WhatsApp</a>` : ''}
          </div>
        </form>
      </div>`;
    }
    // 3) Loja ainda desligada: atendimento pelo WhatsApp, como antes.
    return `<div class="caixa-preco">
        ${linhaDisp}
        ${d.desatualizado ? '<div class="aviso-velho">A disponibilidade será confirmada no pedido.</div>' : ''}
        <p class="caixa-preco-texto">Consulte o preço e feche o pedido direto com o nosso atendimento.</p>
        <div class="caixa-preco-acoes">
          ${zap ? `<a class="btn btn-faixa btn-grande" href="${zap}" target="_blank" rel="noopener">${ic('whatsapp-logo')}Comprar pelo WhatsApp</a>` : ''}
          <a class="btn ${zap ? 'btn-linha' : 'btn-faixa'} btn-grande" href="/cadastro">Criar cadastro</a>
        </div>
        <ul class="caixa-preco-lista">
          <li>${ic('user')}Vendemos para pessoa física</li>
          ${p.atacado ? `<li>${ic('buildings')}Preço de atacado para CNPJ a partir de ${window.MCS.site?.loja?.atacado?.minimo || 5} unidades</li>` : ''}
          <li>${ic('shield-check')}Pedido conferido antes do pagamento</li>
        </ul>
      </div>`;
  }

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
      ${caixaCompra()}
      ${p.aplicacoes.length ? `<h2 style="font-size:1.1rem;margin:22px 0 10px">Aplicações</h2>
        <div class="chips">${p.aplicacoes.map((a) => `<a class="chip" href="/catalogo?aplicacao=${encodeURIComponent(a.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))}">${esc(a)}</a>`).join('')}</div>` : ''}
      <h2 style="font-size:1.1rem;margin:22px 0 10px">Ficha técnica</h2>
      <dl class="ficha">${p.ficha.map((f) => `<div><dt>${esc(f.rotulo)}</dt><dd>${esc(f.valor)}</dd></div>`).join('')}</dl>
      ${p.descricao ? `<h2 style="font-size:1.1rem;margin:22px 0 10px">Descrição</h2><div class="descricao-longa">${esc(p.descricao)}</div>` : ''}
    </div>`;

  alvo.querySelector('.miniaturas')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-src]');
    if (!b) return;
    document.getElementById('foto').src = b.dataset.src;
    alvo.querySelectorAll('.miniaturas button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });

  // Quantidade e carrinho
  const campoQtd = document.getElementById('qtd');
  if (campoQtd) {
    const passo = p.multiploVenda;
    const ler = () => Math.max(passo, Math.round((parseInt(campoQtd.value, 10) || passo) / passo) * passo);
    alvo.querySelector('.qtd').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-q]');
      if (b) campoQtd.value = Math.max(passo, ler() + Number(b.dataset.q) * passo);
    });
    campoQtd.addEventListener('change', () => { campoQtd.value = ler(); });
    document.getElementById('por').addEventListener('click', () => {
      const q = ler();
      carrinho.por(p.codigo, q);
      document.getElementById('por-msg').innerHTML = `<div class="msg msg-ok" style="margin:0">${q} un. no carrinho. <a href="/carrinho"><strong>Ver carrinho e finalizar</strong></a></div>`;
    });
  }

  // Pedido de encomenda
  const enc = document.getElementById('encomenda');
  enc?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const corpo = Object.fromEntries(new FormData(enc).entries());
    corpo.codigo = p.codigo;
    const botao = document.getElementById('enc-enviar');
    botao.disabled = true;
    try {
      await api('/api/encomendas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
      enc.innerHTML = '<div class="msg msg-ok" role="status" style="margin:0"><strong>Pedido de encomenda enviado.</strong><br>Vamos falar com você pelo telefone informado para confirmar prazo e valor.</div>';
    } catch (err) {
      document.getElementById('enc-msg').innerHTML = `<div class="msg msg-erro" role="alert">${esc(err.message)}</div>`;
      botao.disabled = false;
    }
  });

  if (r.relacionados.length) {
    document.getElementById('relacionados-secao').hidden = false;
    document.getElementById('relacionados').innerHTML = r.relacionados.slice(0, 4).map(cartao).join('');
  }
})();
