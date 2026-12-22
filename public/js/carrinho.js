(async function () {
  const { esc, api, ic, dinheiro, carrinho } = window.MCS;
  await window.MCS.iniciar('carrinho');
  const alvo = document.getElementById('carrinho');
  const cepSalvo = () => { try { return sessionStorage.getItem('mcs-cep') || ''; } catch { return ''; } };
  let fretes = null;

  function vazio() {
    alvo.innerHTML = `<div class="vazio" style="grid-column:1/-1;margin:40px 0">
      <h2 style="margin-bottom:8px">Seu carrinho está vazio</h2>
      <p class="muted">Escolha os produtos no catálogo e eles aparecem aqui.</p>
      <a class="btn btn-faixa" href="/catalogo">Ver o catálogo</a></div>`;
  }

  async function pintar() {
    const itens = carrinho.ler();
    if (!itens.length) return vazio();
    let c;
    try {
      c = await api('/api/carrinho', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itens, cupom: carrinho.cupom() }) });
    } catch (e) {
      alvo.innerHTML = `<div class="msg msg-erro" style="grid-column:1/-1;margin:32px 0">${esc(e.message)}</div>`;
      return;
    }
    // O servidor manda: o que saiu de linha ou mudou de quantidade é ajustado aqui também.
    carrinho.gravar(c.itens.map((i) => ({ codigo: i.codigo, quantidade: i.quantidade })));
    if (!c.itens.length) {
      vazio();
      if (c.avisos.length) alvo.insertAdjacentHTML('afterbegin', `<div class="msg msg-info" style="grid-column:1/-1;margin:24px 0 0">${c.avisos.map(esc).join('<br>')}</div>`);
      return;
    }
    alvo.innerHTML = `
      <div>
        ${c.avisos.length ? `<div class="msg msg-info">${c.avisos.map(esc).join('<br>')}</div>` : ''}
        <ul class="itens-carrinho">
          ${c.itens.map((i) => `<li>
            <a class="item-foto" href="/produto/${encodeURIComponent(i.codigo)}">${i.imagem ? `<img src="${esc(i.imagem)}" alt="">` : ''}</a>
            <div class="item-nome"><a href="/produto/${encodeURIComponent(i.codigo)}">${esc(i.nome)}</a><span class="produto-codigo">Cód. ${esc(i.codigo)} · ${dinheiro(i.precoUnitario)} cada</span></div>
            <div class="qtd" role="group" aria-label="Quantidade">
              <button type="button" data-c="${esc(i.codigo)}" data-q="${i.quantidade - i.multiplo}" aria-label="Diminuir">−</button>
              <input inputmode="numeric" value="${i.quantidade}" data-c="${esc(i.codigo)}" aria-label="Quantidade de ${esc(i.nome)}">
              <button type="button" data-c="${esc(i.codigo)}" data-q="${i.quantidade + i.multiplo}" aria-label="Aumentar">+</button>
            </div>
            <strong class="item-total">${dinheiro(i.total)}</strong>
            <button type="button" class="item-tirar" data-c="${esc(i.codigo)}" data-q="0">Tirar</button>
          </li>`).join('')}
        </ul>
        <a href="/catalogo" class="link-mais">Continuar comprando</a>
      </div>
      <aside class="resumo">
        <h2>Resumo</h2>
        <dl>
          <div><dt>Produtos</dt><dd>${dinheiro(c.subtotal)}</dd></div>
          ${c.cupom && c.cupom.ok ? `<div class="linha-cupom"><dt>Cupom ${esc(c.cupom.codigo)}</dt><dd>− ${dinheiro(c.cupom.desconto)}</dd></div><div class="total"><dt>Produtos com desconto</dt><dd>${dinheiro(c.subtotal - c.cupom.desconto)}</dd></div>` : ''}
          ${c.descontoPix > 0 ? `<div class="selo-atacado"><dt style="color:inherit">Produtos pagando no Pix</dt><dd>${dinheiro(c.subtotal - c.descontoPix)}</dd></div>` : ''}
        </dl>
        <form id="cupom-form" class="cep-form">
          <label for="cupom">Cupom de desconto</label>
          <div><input id="cupom" placeholder="Digite o código" maxlength="24" autocapitalize="characters" autocomplete="off" value="${esc(c.cupom ? c.cupom.codigo : '')}"><button class="btn btn-escuro btn-pequeno" type="submit">${c.cupom && c.cupom.ok ? 'Trocar' : 'Aplicar'}</button></div>
          ${c.cupom ? `<p class="cupom-msg ${c.cupom.ok ? 'ok' : 'erro'}">${esc(c.cupom.mensagem)}${c.cupom.ok && c.pixPct > 0 ? ' Não soma com o desconto do Pix.' : ''}${c.cupom.ok ? ' <button type="button" class="link-botao" id="cupom-tirar">Tirar</button>' : ''}</p>` : ''}
        </form>
        <form id="cep-form" class="cep-form">
          <label for="cep">Calcular frete</label>
          <div><input id="cep" inputmode="numeric" placeholder="Seu CEP" maxlength="9" value="${esc(cepSalvo())}"><button class="btn btn-escuro btn-pequeno" type="submit">Calcular</button></div>
        </form>
        <div id="fretes"></div>
        ${c.ligada ? '<a class="btn btn-faixa btn-grande" style="width:100%" href="/finalizar">Finalizar compra</a>' : '<div class="msg msg-info" style="margin:0">A compra pelo site ainda não está ligada. Fale com o nosso atendimento.</div>'}
        ${c.itens.some((i) => i.temAtacado) ? `<p class="resumo-nota">${ic('buildings')}Tem CNPJ? A partir de ${c.atacadoMinimo} unidades do mesmo produto, o preço de atacado aparece quando você informa o CNPJ na próxima tela.</p>` : ''}
        <p class="resumo-nota">${ic('shield-check')}Pagamento pelo Mercado Pago: Pix ou cartão.</p>
      </aside>`;
    if (fretes) mostrarFretes();
  }

  function mostrarFretes() {
    const el = document.getElementById('fretes');
    if (!el || !fretes) return;
    el.innerHTML = fretes.erro
      ? `<div class="msg msg-erro">${esc(fretes.erro)}</div>`
      : `<ul class="fretes-lista">${fretes.opcoes.map((o) => `<li><span>${esc(`${o.empresa} ${o.nome}`.trim())}${o.prazoDias ? `<small>até ${o.prazoDias} dias úteis</small>` : ''}</span><strong>${dinheiro(o.preco)}</strong></li>`).join('')}</ul>`;
  }

  async function calcular(cep) {
    const el = document.getElementById('fretes');
    el.innerHTML = '<p class="muted">Calculando…</p>';
    try {
      fretes = await api('/api/frete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cep, itens: carrinho.ler() }) });
      try { sessionStorage.setItem('mcs-cep', cep); } catch { /* sem armazenamento */ }
    } catch (e) {
      fretes = { erro: e.message };
    }
    mostrarFretes();
  }

  alvo.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-c][data-q]');
    if (!b) return;
    carrinho.mudar(b.dataset.c, Math.max(0, Number(b.dataset.q)));
    fretes = null;
    pintar();
  });
  alvo.addEventListener('change', (e) => {
    const i = e.target.closest('input[data-c]');
    if (!i) return;
    carrinho.mudar(i.dataset.c, Math.max(0, parseInt(i.value, 10) || 0));
    fretes = null;
    pintar();
  });
  alvo.addEventListener('click', (e) => {
    if (e.target.id !== 'cupom-tirar') return;
    carrinho.cupom('');
    pintar();
  });
  alvo.addEventListener('submit', (e) => {
    if (e.target.id === 'cupom-form') {
      e.preventDefault();
      carrinho.cupom(document.getElementById('cupom').value.trim().toUpperCase());
      pintar();
      return;
    }
    if (e.target.id !== 'cep-form') return;
    e.preventDefault();
    calcular(document.getElementById('cep').value);
  });

  await pintar();
})();
