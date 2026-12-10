(async function () {
  const { esc, api, ic, dinheiro, linkZap } = window.MCS;
  await window.MCS.iniciar('carrinho');
  const alvo = document.getElementById('pedido');
  const numero = decodeURIComponent(location.pathname.split('/').pop() || '');
  const chave = new URLSearchParams(location.search).get('chave') || '';
  // Tira da barra de endereço os dados que o Mercado Pago acrescenta na volta.
  history.replaceState(null, '', `/pedido/${encodeURIComponent(numero)}?chave=${encodeURIComponent(chave)}`);

  const ROTULO = {
    aguardando_pagamento: ['Aguardando pagamento', 'ultimas'],
    pago: ['Pagamento aprovado', 'disponivel'],
    cancelado: ['Pedido cancelado', 'consulta'],
    estornado: ['Pagamento devolvido', 'consulta'],
  };
  const STATUS_MP = { pending: 'O pagamento foi iniciado e ainda não caiu. Pix e boleto podem levar alguns minutos.', in_process: 'O pagamento está em análise no Mercado Pago.', rejected: 'O pagamento foi recusado. Você pode tentar de novo com outra forma de pagamento.' };

  let tentativas = 0;
  async function carregar() {
    let p;
    try {
      p = await api(`/api/pedidos/${encodeURIComponent(numero)}?chave=${encodeURIComponent(chave)}`);
    } catch (e) {
      alvo.innerHTML = `<div class="vazio"><h1 style="font-size:1.5rem;margin-bottom:8px">Pedido não encontrado</h1><p class="muted">${esc(e.message)}</p><a class="btn btn-escuro" href="/catalogo">Ir para o catálogo</a></div>`;
      return;
    }
    const [rotulo, cor] = ROTULO[p.situacao] || [p.situacao, 'consulta'];
    const zap = linkZap(`Olá! Quero falar sobre o pedido ${p.numero} do site.`);
    const topo = p.situacao === 'pago'
      ? `<div class="pedido-ok">${ic('check-circle')}<div><h1>Obrigado, ${esc(p.nome.split(' ')[0])}!</h1><p>Recebemos o pagamento do pedido <strong>${esc(p.numero)}</strong>. Nossa equipe vai separar os produtos e falar com você pelo WhatsApp ou e-mail informado.</p></div></div>`
      : `<h1 style="font-size:clamp(1.5rem,3vw,2rem);margin-bottom:8px">Pedido ${esc(p.numero)}</h1>`;
    alvo.innerHTML = `
      ${topo}
      <div class="form-caixa" style="margin-top:20px">
        <div class="linha-pedido"><span class="disp disp-${cor}">${esc(rotulo)}</span><span class="muted">Feito em ${new Date(p.criadoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span></div>
        ${p.demo ? '<div class="msg msg-info">Modo demonstração: este pedido é só um exemplo e não tem pagamento de verdade.</div>' : ''}
        ${p.situacao === 'aguardando_pagamento' && !p.demo ? `<p style="margin:14px 0">${esc(STATUS_MP[p.statusPagamento] || 'Assim que o pagamento for aprovado, esta página atualiza sozinha.')}</p>
          ${p.linkPagamento ? `<a class="btn btn-faixa btn-grande" href="${esc(p.linkPagamento)}">Pagar agora</a>` : ''}` : ''}
        <ul class="resumo-itens" style="margin-top:18px">${p.itens.map((i) => `<li><span>${i.quantidade} x ${esc(i.nome)}<small>Cód. ${esc(i.codigo)}</small></span><strong>${dinheiro(i.precoUnitario * i.quantidade)}</strong></li>`).join('')}</ul>
        <dl class="resumo-totais">
          <div><dt>Produtos</dt><dd>${dinheiro(p.subtotal)}</dd></div>
          ${p.desconto ? `<div class="linha-cupom"><dt>Cupom ${esc(p.cupom || '')}</dt><dd>− ${dinheiro(p.desconto)}</dd></div>` : ''}
          <div><dt>Frete (${esc(`${p.frete.empresa} ${p.frete.nome}`.trim())})</dt><dd>${dinheiro(p.frete.preco)}</dd></div>
          <div class="total"><dt>Total</dt><dd>${dinheiro(p.total)}</dd></div>
        </dl>
        <p class="muted" style="margin:14px 0 0">Entrega em ${esc(p.cidade)}${p.frete.prazoDias ? `, em até ${p.frete.prazoDias} dias úteis depois do envio` : ''}.</p>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:20px">
        <a class="btn btn-escuro" href="/catalogo">Continuar comprando</a>
        ${zap ? `<a class="btn btn-linha" href="${zap}" target="_blank" rel="noopener">${ic('whatsapp-logo')}Falar sobre este pedido</a>` : ''}
      </div>
      <p class="muted" style="font-size:.88rem;margin-top:16px">Guarde o endereço desta página para acompanhar o pedido.</p>`;
    // Enquanto espera o pagamento, confere de tempos em tempos (por uns 5 minutos).
    if (p.situacao === 'aguardando_pagamento' && !p.demo && tentativas++ < 30) setTimeout(carregar, 10000);
  }
  await carregar();
})();
