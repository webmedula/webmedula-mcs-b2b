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
  const STATUS_MP = { pending: 'O pagamento foi iniciado e ainda não caiu. O Pix pode levar alguns minutos.', in_process: 'O pagamento está em análise no Mercado Pago.', rejected: 'O pagamento foi recusado. Você pode tentar de novo com outra forma de pagamento.' };
  // v33: motivo da recusa do cartao, em palavras simples.
  const RECUSA = {
    cc_rejected_insufficient_amount: 'O cartão não tem limite suficiente.',
    cc_rejected_bad_filled_security_code: 'O código de segurança (CVV) está errado.',
    cc_rejected_bad_filled_date: 'A data de validade do cartão está errada.',
    cc_rejected_bad_filled_card_number: 'O número do cartão está errado.',
    cc_rejected_bad_filled_other: 'Algum dado do cartão está errado. Confira e tente de novo.',
    cc_rejected_call_for_authorize: 'O banco pediu autorização. Ligue para o banco do cartão e tente de novo.',
    cc_rejected_card_disabled: 'O cartão está bloqueado. Ligue para o banco ou use outro cartão.',
    cc_rejected_duplicated_payment: 'Já existe um pagamento igual a este. Confira antes de tentar de novo.',
    cc_rejected_high_risk: 'O pagamento foi recusado por segurança. Tente outro cartão ou pague com Pix.',
    cc_rejected_max_attempts: 'Foram muitas tentativas com este cartão. Use outro cartão ou pague com Pix.',
    cc_rejected_blacklist: 'Não foi possível usar este cartão. Tente outro cartão ou pague com Pix.',
    cc_rejected_other_reason: 'O banco recusou o pagamento. Tente outro cartão ou pague com Pix.',
  };

  const urlPedido = `/api/pedidos/${encodeURIComponent(numero)}?chave=${encodeURIComponent(chave)}`;
  let tentativas = 0;
  let atual = null;
  let brick = null; // formulario do Mercado Pago montado na tela
  let forma = ''; // v44: 'pix' ou 'cartao'; o total muda com a forma
  let outraForma = false; // cliente pediu para trocar o Pix/boleto por outra forma

  // ---------------- v33: pagamento dentro do site ----------------
  function areaPagarNoSite(p) {
    const recusa = p.statusPagamento === 'rejected'
      ? `<div class="msg msg-erro" style="margin:14px 0 0">${esc(RECUSA[p.detalhePagamento] || STATUS_MP.rejected)}</div>` : '';
    // O link do Mercado Pago tem o valor da forma escolhida ao fechar o pedido: só aparece para ela.
    const reserva = p.linkPagamento && (p.formas.pix === p.formas.cartao || p.formaPreferencia === forma) ? `<p class="muted pagar-reserva">Prefere pagar na tela do Mercado Pago? <a href="${esc(p.linkPagamento)}">Abrir o Mercado Pago</a></p>` : '';
    if (p.pix && !outraForma) {
      const vence = p.pix.expiraEm ? ` até ${new Date(p.pix.expiraEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '';
      return `<div class="pagar-pix">
          <h2>Pague com Pix</h2>
          <p class="muted">Abra o app do seu banco, escolha Pix e leia o QR Code ou cole o código. Vale${esc(vence)}. Esta página confirma sozinha quando o pagamento cair.</p>
          ${p.pix.imagem ? `<img class="pix-qr" src="data:image/png;base64,${p.pix.imagem}" width="220" height="220" alt="QR Code do Pix">` : ''}
          <label class="pix-codigo"><span>Pix copia e cola</span><textarea readonly rows="3" id="pix-codigo">${esc(p.pix.codigo)}</textarea></label>
          <div class="pagar-acoes"><button type="button" class="btn btn-faixa" id="pix-copiar">Copiar código Pix</button><button type="button" class="btn btn-linha" id="pagar-outra">Pagar de outro jeito</button></div>
        </div>`;
    }
    if (p.boleto && !outraForma) {
      const vence = p.boleto.venceEm ? ` Vence em ${new Date(p.boleto.venceEm).toLocaleDateString('pt-BR')}.` : '';
      return `<div class="pagar-pix">
          <h2>Boleto gerado</h2>
          <p class="muted">Pague no app do banco ou numa lotérica.${esc(vence)} O boleto leva até 2 dias úteis para ser confirmado; enviamos o pedido depois disso.</p>
          ${p.boleto.codigoBarras ? `<label class="pix-codigo"><span>Linha digitável</span><textarea readonly rows="2" id="pix-codigo">${esc(p.boleto.codigoBarras)}</textarea></label>` : ''}
          <div class="pagar-acoes"><a class="btn btn-faixa" href="${esc(p.boleto.link)}" target="_blank" rel="noopener">Abrir o boleto</a>${p.boleto.codigoBarras ? '<button type="button" class="btn btn-linha" id="pix-copiar">Copiar linha digitável</button>' : ''}<button type="button" class="btn btn-linha" id="pagar-outra">Pagar de outro jeito</button></div>
        </div>`;
    }
    return `${recusa}
      <div class="pagar-site">
        <h2>Pagamento</h2>
        <p class="muted">Sem sair do site. O pagamento é processado pelo Mercado Pago; não guardamos os dados do seu cartão.</p>
        <div class="fretes" id="formas" role="radiogroup" aria-label="Forma de pagamento" style="margin-bottom:14px">${[['pix', 'Pix'], ['cartao', 'Cartão de crédito ou débito']].map(([id, nome]) => `<label class="frete-opcao"><input type="radio" name="forma" value="${id}"${forma === id ? ' checked' : ''}><span>${nome}${id === 'pix' && p.formas.pix < p.formas.cartao ? `<small><b class="selo-atacado">${dinheiro(p.formas.cartao - p.formas.pix)} de desconto</b></small>` : ''}</span><strong>${dinheiro(p.formas[id])}</strong></label>`).join('')}</div>
        <div id="mp-brick"><p class="muted">Carregando as formas de pagamento…</p></div>
        <div id="mp-erro"></div>
        ${reserva}
      </div>`;
  }

  function carregarSdk() {
    if (window.MercadoPago) return Promise.resolve();
    return new Promise((ok, falha) => {
      const sc = document.createElement('script');
      sc.src = 'https://sdk.mercadopago.com/js/v2';
      sc.onload = () => ok();
      sc.onerror = () => falha(new Error('sdk'));
      document.head.appendChild(sc);
    });
  }

  function erroNoPagamento(texto) {
    const caixa = document.getElementById('mp-erro');
    if (caixa) caixa.innerHTML = texto ? `<div class="msg msg-erro" style="margin-top:12px">${esc(texto)}</div>` : '';
  }

  let vezBrick = 0; // trocou a forma enquanto o formulário carregava: vale só o último
  async function montarBrick(p) {
    const vez = ++vezBrick;
    if (!document.getElementById('mp-brick')) return;
    try {
      await carregarSdk();
    } catch {
      document.getElementById('mp-brick').innerHTML = `<div class="msg msg-erro">Não conseguimos carregar o pagamento.${p.linkPagamento ? ` <a href="${esc(p.linkPagamento)}">Pague na tela do Mercado Pago</a>.` : ' Recarregue a página.'}</div>`;
      return;
    }
    if (vez !== vezBrick) return;
    const g = p.pagador || {};
    const mp = new window.MercadoPago(p.mpPublicKey, { locale: 'pt-BR' });
    document.getElementById('mp-brick').innerHTML = '';
    const novoBrick = await mp.bricks().create('payment', 'mp-brick', {
      initialization: {
        amount: p.formas[forma],
        // v38: sem preferenceId. Com ele o formulario mostra a opcao "Conta Mercado Pago", que leva o cliente
        // para fora do site; assim cartao e Pix ficam todos aqui.
        payer: {
          email: g.email,
          firstName: g.nome,
          lastName: g.sobrenome,
          identification: g.documento ? { type: g.tipoDocumento, number: g.documento } : undefined,
          address: { zipCode: g.cep, federalUnit: g.uf, city: g.cidade, neighborhood: g.bairro, streetName: g.rua, streetNumber: g.numero, complement: g.complemento || undefined },
        },
      },
      customization: {
        paymentMethods: {
          // v44: só a forma escolhida, porque o valor é diferente em cada uma. Sem boleto.
          ...(forma === 'pix' ? { bankTransfer: 'all' } : { creditCard: 'all', debitCard: 'all', maxInstallments: p.parcelasMax || 12 }),
        },
        visual: { style: { customVariables: { baseColor: '#f25c05' } } },
      },
      callbacks: {
        onReady: () => {},
        onError: (e) => { console.warn('[pagamento]', e); },
        onSubmit: ({ selectedPaymentMethod, formData }) => {
          // Conta do Mercado Pago: o proprio formulario leva o cliente para o Mercado Pago.
          if (selectedPaymentMethod === 'wallet_purchase' || !formData) return Promise.resolve();
          erroNoPagamento('');
          return api(`/api/pedidos/${encodeURIComponent(numero)}/pagar?chave=${encodeURIComponent(chave)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ formData }),
          }).then((novo) => {
            outraForma = false;
            desmontar();
            mostrar(novo);
          }).catch((e) => {
            erroNoPagamento(e.message);
            throw e;
          });
        },
      },
    });
    if (vez !== vezBrick) { try { novoBrick.unmount(); } catch { /* ja saiu da tela */ } return; }
    brick = novoBrick;
  }

  function desmontar() {
    try { brick && brick.unmount(); } catch { /* ja saiu da tela */ }
    brick = null;
  }

  async function carregar() {
    let p;
    try {
      p = await api(urlPedido);
    } catch (e) {
      if (atual) return; // falha passageira ao conferir: mantem a tela
      alvo.innerHTML = `<div class="vazio"><h1 style="font-size:1.5rem;margin-bottom:8px">Pedido não encontrado</h1><p class="muted">${esc(e.message)}</p><a class="btn btn-escuro" href="/catalogo">Ir para o catálogo</a></div>`;
      return;
    }
    // Com o formulario de pagamento aberto, so redesenha se o pedido mudou de situacao (ex.: Pix caiu).
    const mudou = !atual || atual.situacao !== p.situacao || atual.statusPagamento !== p.statusPagamento || !!atual.pix !== !!p.pix || !!atual.boleto !== !!p.boleto;
    if (mudou || !brick) mostrar(p);
    else atual = p;
    // Enquanto espera o pagamento, confere de tempos em tempos (Pix e boleto podem demorar).
    if (p.situacao === 'aguardando_pagamento' && !p.demo && tentativas++ < (p.transparente ? 180 : 30)) setTimeout(carregar, 10000);
  }

  function mostrar(p) {
    desmontar();
    atual = p;
    if (!forma || p.situacao !== 'aguardando_pagamento' || (p.pix && !outraForma)) forma = p.forma;
    const aberto = p.situacao === 'aguardando_pagamento';
    const total = aberto ? p.formas[forma] : p.total;
    const descPix = aberto ? (forma === 'pix' ? p.formas.cartao - p.formas.pix : 0) : p.descontoPix;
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
        ${p.situacao === 'aguardando_pagamento' && !p.demo ? (p.transparente ? areaPagarNoSite(p) : `<p style="margin:14px 0">${esc(STATUS_MP[p.statusPagamento] || 'Assim que o pagamento for aprovado, esta página atualiza sozinha.')}</p>
          ${p.linkPagamento ? `<a class="btn btn-faixa btn-grande" href="${esc(p.linkPagamento)}">Pagar agora</a>` : ''}`) : ''}
        <ul class="resumo-itens" style="margin-top:18px">${p.itens.map((i) => `<li><span>${i.quantidade} x ${esc(i.nome)}<small>Cód. ${esc(i.codigo)}</small></span><strong>${dinheiro(i.precoUnitario * i.quantidade)}</strong></li>`).join('')}</ul>
        <dl class="resumo-totais">
          <div><dt>Produtos</dt><dd>${dinheiro(p.subtotal)}</dd></div>
          ${p.desconto ? `<div class="linha-cupom"><dt>Cupom ${esc(p.cupom || '')}</dt><dd>− ${dinheiro(p.desconto)}</dd></div>` : ''}
          ${descPix > 0.004 ? `<div class="selo-atacado"><dt style="color:inherit">Desconto no Pix</dt><dd>− ${dinheiro(descPix)}</dd></div>` : ''}
          <div><dt>Frete (${esc(`${p.frete.empresa} ${p.frete.nome}`.trim())})</dt><dd>${dinheiro(p.frete.preco)}</dd></div>
          <div class="total"><dt>Total</dt><dd>${dinheiro(total)}</dd></div>
        </dl>
        <p class="muted" style="margin:14px 0 0">Entrega em ${esc(p.cidade)}${p.frete.prazoDias ? `, em até ${p.frete.prazoDias} dias úteis depois do envio` : ''}.</p>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:20px">
        <a class="btn btn-escuro" href="/catalogo">Continuar comprando</a>
        ${zap ? `<a class="btn btn-linha" href="${zap}" target="_blank" rel="noopener">${ic('whatsapp-logo')}Falar sobre este pedido</a>` : ''}
      </div>
      <p class="muted" style="font-size:.88rem;margin-top:16px">Guarde o endereço desta página para acompanhar o pedido.</p>`;
    if (p.situacao === 'aguardando_pagamento' && !p.demo && p.transparente) {
      const copiar = document.getElementById('pix-copiar');
      if (copiar) copiar.addEventListener('click', async () => {
        const campo = document.getElementById('pix-codigo');
        try { await navigator.clipboard.writeText(campo.value); } catch { campo.select(); document.execCommand('copy'); }
        copiar.textContent = 'Copiado!';
        setTimeout(() => { copiar.textContent = p.pix ? 'Copiar código Pix' : 'Copiar linha digitável'; }, 2500);
      });
      const outra = document.getElementById('pagar-outra');
      if (outra) outra.addEventListener('click', () => { outraForma = true; mostrar(p); });
      const formas = document.getElementById('formas');
      if (formas) formas.addEventListener('change', (e) => { forma = e.target.value; mostrar(p); document.querySelector('#formas :checked')?.focus(); });
      montarBrick(p).catch((e) => {
        console.warn('[pagamento]', e);
        erroNoPagamento('Não conseguimos abrir o pagamento agora. Recarregue a página ou fale com o nosso atendimento.');
      });
    }
  }
  await carregar();
})();
