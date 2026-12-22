(async function () {
  const { esc, api, ic, dinheiro, carrinho } = window.MCS;
  await window.MCS.iniciar('carrinho');
  const $ = (id) => document.getElementById(id);
  const form = $('form');
  const msg = (tipo, html) => {
    $('msg').innerHTML = html ? `<div class="msg msg-${tipo}" role="${tipo === 'erro' ? 'alert' : 'status'}">${html}</div>` : '';
    if (html) $('msg').scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  let c = null; // carrinho conferido pelo servidor
  let opcoes = []; // fretes cotados
  let freteId = '';
  let cepCotado = '';
  let enviando = false;
  let forma = 'pix'; // v44: o total muda com a forma de pagamento

  if (!carrinho.ler().length) { location.replace('/carrinho'); return; }

  // v43: quem vem do catálogo online já informou os dados; eles ficam só nesta aba do navegador.
  try {
    const cli = JSON.parse(sessionStorage.getItem('mcs-cliente') || 'null');
    if (cli) for (const k of ['nome', 'documento', 'email', 'telefone']) if (cli[k] && !$(k).value) $(k).value = cli[k];
  } catch { /* sem armazenamento */ }

  // v43: com CNPJ completo, o servidor confere a empresa e aplica o preço de atacado.
  const cnpjDigitado = () => { const d = $('documento').value.replace(/\D/g, ''); return d.length === 14 ? d : ''; };
  let vez = 0;
  async function conferir() {
    const n = ++vez;
    const r = await api('/api/carrinho', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itens: carrinho.ler(), cupom: carrinho.cupom(), documento: cnpjDigitado() }) });
    if (n === vez) c = r;
    return n === vez;
  }
  function mostrarAtacado() {
    const a = c.atacado;
    $('atacado').innerHTML = a ? `<div class="msg ${a.liberado ? 'msg-ok' : 'msg-info'}" style="margin:0 0 16px">${a.razaoSocial ? `<strong>${esc(a.razaoSocial)}</strong><br>` : ''}${esc(a.mensagem)}${a.liberado && !c.itens.some((i) => i.atacado) ? ` Ele vale a partir de ${c.atacadoMinimo} unidades do mesmo produto.` : ''}</div>` : '';
  }
  try {
    await conferir();
  } catch (e) {
    msg('erro', esc(e.message));
    return;
  }
  if (!c.itens.length || c.avisos.length || !c.ligada) { location.replace('/carrinho'); return; }

  const cupomOk = () => (c.cupom && c.cupom.ok ? c.cupom.desconto : 0);
  function totalNa(qual) {
    const f = opcoes.find((o) => o.id === freteId);
    return c.subtotal - cupomOk() - (qual === 'pix' ? c.descontoPix : 0) + (f ? f.preco : 0);
  }
  function pintarFormas() {
    const op = (id, nome, nota) => `<label class="frete-opcao"><input type="radio" name="forma" value="${id}"${forma === id ? ' checked' : ''}><span>${nome}${nota ? `<small>${nota}</small>` : ''}</span><strong>${dinheiro(totalNa(id))}</strong></label>`;
    const pix = c.descontoPix > 0
      ? `<b class="selo-atacado">${String(c.pixPct).replace('.', ',')}% de desconto nos produtos</b>`
      : cupomOk() && c.pixPct > 0 ? 'O desconto do Pix não soma com cupom' : 'Aprovação na hora';
    const foco = document.activeElement?.name === 'forma';
    $('formas').innerHTML = op('pix', 'Pix', pix) + op('cartao', 'Cartão de crédito ou débito', 'Os dados do cartão são pedidos na próxima tela');
    if (foco) $('formas').querySelector(':checked').focus();
  }

  function resumo() {
    pintarFormas();
    const f = opcoes.find((o) => o.id === freteId);
    const desconto = cupomOk();
    $('resumo').innerHTML = `
      <h2>Seu pedido</h2>
      <ul class="resumo-itens">${c.itens.map((i) => `<li><span>${i.quantidade} x ${esc(i.nome)}${i.atacado ? `<small class="selo-atacado">Atacado, ${dinheiro(i.precoUnitario)} cada</small>` : ''}</span><strong>${dinheiro(i.total)}</strong></li>`).join('')}</ul>
      <dl>
        <div><dt>Produtos</dt><dd>${dinheiro(c.subtotal)}</dd></div>
        ${desconto ? `<div class="linha-cupom"><dt>Cupom ${esc(c.cupom.codigo)}</dt><dd>− ${dinheiro(desconto)}</dd></div>` : ''}
        ${c.economia > 0 ? `<div class="selo-atacado"><dt style="color:inherit">Economia no atacado</dt><dd>${dinheiro(c.economia)}</dd></div>` : ''}
        ${forma === 'pix' && c.descontoPix > 0 ? `<div class="selo-atacado"><dt style="color:inherit">Desconto no Pix</dt><dd>− ${dinheiro(c.descontoPix)}</dd></div>` : ''}
        <div><dt>Frete</dt><dd>${f ? dinheiro(f.preco) : 'Informe o CEP'}</dd></div>
        <div class="total"><dt>Total ${forma === 'pix' ? 'no Pix' : 'no cartão'}</dt><dd>${dinheiro(totalNa(forma))}</dd></div>
      </dl>
      <button class="btn btn-faixa btn-grande" style="width:100%" type="submit" form="form" id="pagar"${f && !enviando ? '' : ' disabled'}>${enviando ? 'Abrindo o pagamento…' : 'Ir para o pagamento'}</button>
      <p class="resumo-nota">${ic('shield-check')}O pagamento é processado pelo Mercado Pago, com Pix ou cartão. A MCS não vê os dados do seu cartão.</p>
      <a href="/carrinho" class="link-mais">Voltar ao carrinho</a>`;
  }

  function pintarFretes(erro) {
    $('fretes').innerHTML = erro
      ? `<div class="msg msg-erro" style="margin:0">${esc(erro)}</div>`
      : opcoes.map((o) => `<label class="frete-opcao"><input type="radio" name="frete" value="${esc(o.id)}"${o.id === freteId ? ' checked' : ''}>
          <span>${esc(`${o.empresa} ${o.nome}`.trim())}${o.prazoDias ? `<small>Chega em até ${o.prazoDias} dias úteis depois do envio</small>` : ''}</span><strong>${dinheiro(o.preco)}</strong></label>`).join('');
  }

  async function cotar() {
    const cep = $('cep').value.replace(/\D/g, '');
    if (cep.length !== 8 || cep === cepCotado) return;
    cepCotado = cep;
    opcoes = [];
    freteId = '';
    $('fretes').innerHTML = '<p class="muted" style="margin:0">Calculando o frete…</p>';
    resumo();
    // Endereço pelo CEP (se falhar, o cliente preenche à mão).
    api(`/api/cep/${cep}`).then((e) => {
      for (const k of ['rua', 'bairro', 'cidade', 'uf']) if (e[k] && !$(k).value) $(k).value = e[k];
      $('cep-ajuda').textContent = 'Confira o endereço e preencha o número.';
      if (!$('numero').value) $('numero').focus();
    }).catch((e) => { $('cep-ajuda').textContent = e.message; });
    try {
      const r = await api('/api/frete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cep, itens: carrinho.ler(), documento: cnpjDigitado() }) });
      opcoes = r.opcoes;
      freteId = opcoes[0]?.id || '';
      pintarFretes();
    } catch (e) {
      cepCotado = '';
      pintarFretes(e.message);
    }
    resumo();
  }

  $('cep').addEventListener('input', () => {
    const d = $('cep').value.replace(/\D/g, '').slice(0, 8);
    $('cep').value = d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
    if (d.length === 8) cotar();
  });
  $('formas').addEventListener('change', (e) => { if (e.target.name === 'forma') { forma = e.target.value; resumo(); } });
  $('fretes').addEventListener('change', (e) => {
    if (e.target.name === 'frete') { freteId = e.target.value; resumo(); }
  });
  try {
    mostrarAtacado();
    const salvo = sessionStorage.getItem('mcs-cep');
    if (salvo) { $('cep').value = salvo; $('cep').dispatchEvent(new Event('input')); }
  } catch { /* sem armazenamento */ }

  // Carrinho abandonado: assim que há telefone ou e-mail, o contato e o carrinho ficam guardados
  // para a equipe ajudar se a compra não for concluída (avisado no formulário).
  let rascunho = '';
  try { rascunho = sessionStorage.getItem('mcs-rascunho') || ''; } catch { /* sem armazenamento */ }
  let ultimoRascunho = '';
  let espera = 0;
  function guardarRascunho() {
    if (enviando) return;
    const tel = $('telefone').value.replace(/\D/g, '');
    const email = $('email').value.trim();
    if (tel.length < 10 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
    const corpo = JSON.stringify({ id: rascunho, nome: $('nome').value, telefone: $('telefone').value, email, cep: $('cep').value, documento: $('documento').value, itens: carrinho.ler(), site: form.elements.site.value });
    if (corpo === ultimoRascunho) return;
    ultimoRascunho = corpo;
    fetch('/api/rascunho', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: corpo, keepalive: true })
      .then((r) => r.json())
      .then((r) => { if (r && r.id) { rascunho = r.id; try { sessionStorage.setItem('mcs-rascunho', r.id); } catch { /* sem armazenamento */ } } })
      .catch(() => undefined);
  }
  for (const k of ['nome', 'email', 'telefone', 'cep']) {
    $(k).addEventListener('change', () => { clearTimeout(espera); espera = setTimeout(guardarRascunho, 800); });
  }

  // Trocou o CPF/CNPJ: o preço pode mudar entre varejo e atacado.
  let docConferido = cnpjDigitado();
  $('documento').addEventListener('input', async () => {
    const doc = cnpjDigitado();
    if (doc === docConferido) return;
    docConferido = doc;
    const antes = c.subtotal;
    try { if (!(await conferir())) return; } catch (err) { msg('erro', esc(err.message)); return; }
    mostrarAtacado();
    if (c.subtotal !== antes && cepCotado) { cepCotado = ''; cotar(); }
    resumo();
  });
  if ($('telefone').value) guardarRascunho();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (enviando) return;
    const f = Object.fromEntries(new FormData(form).entries());
    const falta = [['nome', 'o nome'], ['documento', 'o CPF ou CNPJ'], ['email', 'o e-mail'], ['telefone', 'o telefone'], ['cep', 'o CEP'], ['rua', 'a rua'], ['numero', 'o número'], ['bairro', 'o bairro'], ['cidade', 'a cidade'], ['uf', 'o estado']]
      .find(([k]) => !String(f[k] || '').trim());
    if (falta) { msg('erro', `Preencha ${falta[1]}.`); $(falta[0]).focus(); return; }
    if (!freteId) return msg('erro', 'Escolha uma forma de entrega.');
    enviando = true;
    msg('', '');
    resumo();
    try {
      const r = await api('/api/pedidos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cliente: { nome: f.nome, documento: f.documento, email: f.email, telefone: f.telefone },
          endereco: { cep: f.cep, rua: f.rua, numero: f.numero, complemento: f.complemento, bairro: f.bairro, cidade: f.cidade, uf: f.uf },
          itens: carrinho.ler(),
          freteId,
          subtotal: c.subtotal,
          forma,
          descontoPix: c.descontoPix,
          observacao: f.observacao,
          cupom: c.cupom && c.cupom.ok ? c.cupom.codigo : '',
          rascunho,
          site: f.site,
        }),
      });
      if (!r.numero) throw new Error('Não foi possível concluir agora. Tente de novo em instantes.');
      try { localStorage.setItem('mcs-ultimo-pedido', `/pedido/${r.numero}?chave=${r.chave}`); } catch { /* sem armazenamento */ }
      carrinho.limpar();
      try { sessionStorage.removeItem('mcs-rascunho'); sessionStorage.removeItem('mcs-cliente'); } catch { /* sem armazenamento */ }
      location.href = r.pagar || `/pedido/${r.numero}?chave=${r.chave}`;
    } catch (err) {
      enviando = false;
      // Frete ou estoque mudou: força nova cotação.
      if (err.status === 409) { await conferir().catch(() => undefined); mostrarAtacado(); cepCotado = ''; cotar(); }
      msg('erro', esc(err.message));
      resumo();
    }
  });

  resumo();
})();
