// v43: catálogo online. Todos os produtos numa página, pedido montado ali mesmo e dados só no final.
// Etapas pelo endereço (#pedido, #dados), para o botão Voltar do celular funcionar.
(async function () {
  const { esc, api, dinheiro, carrinho, linkZap } = window.MCS;
  const site = await window.MCS.iniciar('catalogo-online');
  const $ = (id) => document.getElementById(id);
  const main = $('co-main');
  const post = (url, corpo) => api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const digitos = (s) => String(s || '').replace(/\D/g, '');
  const limpo = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  let dados;
  try { dados = await api('/api/catalogo-online'); } catch (e) {
    main.innerHTML = `<div class="msg msg-erro" style="margin:24px 0">${esc(e.message)} <a href="/catalogo">Ver o catálogo</a></div>`;
    return;
  }
  const min = dados.atacado.minimo;
  const temAtacado = dados.atacado.ligado;
  const porCodigo = new Map(dados.departamentos.flatMap((d) => d.itens.map((p) => [p.codigo, p])));
  for (const p of porCodigo.values()) p.alvo = limpo(`${p.nome} ${p.codigo} ${p.detalhe} ${p.busca}`);

  let dep = '';
  let busca = '';
  let conferido = null; // carrinho respondido pelo servidor
  let vez = 0; // descarta resposta atrasada
  let rolagem = 0;

  let cli = { tipo: 'cpf', nome: '', documento: '', telefone: '', email: '' };
  try { cli = { ...cli, ...JSON.parse(sessionStorage.getItem('mcs-cliente') || '{}') }; } catch { /* sem armazenamento */ }
  const guardarCli = () => { try { sessionStorage.setItem('mcs-cliente', JSON.stringify(cli)); } catch { /* sem armazenamento */ } };

  const qtd = (codigo) => carrinho.ler().find((i) => i.codigo === codigo)?.quantidade || 0;
  function mudar(codigo, n) {
    const q = Math.max(0, Math.min(99999, Math.floor(n) || 0));
    if (!qtd(codigo) && q) carrinho.por(codigo, q); else carrinho.mudar(codigo, q);
  }
  // Só entra na soma o que está neste catálogo e pode ser comprado; o servidor confere tudo na etapa do pedido.
  const linhas = () => carrinho.ler().map((i) => ({ ...i, p: porCodigo.get(i.codigo) })).filter((i) => i.p && i.p.compravel);
  const soma = () => linhas().reduce((s, i) => s + i.quantidade * i.p.preco, 0);
  const unidades = () => linhas().reduce((s, i) => s + i.quantidade, 0);

  const passo = (p, q, nome) => `<div class="qtd" role="group" aria-label="Quantidade de ${esc(nome)}">
    <button type="button" data-menos="${esc(p)}" aria-label="Diminuir">−</button>
    <input inputmode="numeric" data-qtd="${esc(p)}" value="${q}" maxlength="5" aria-label="Quantidade de ${esc(nome)}">
    <button type="button" data-mais="${esc(p)}" aria-label="Aumentar">+</button></div>`;

  function acao(p) {
    if (!p.compravel) {
      const z = linkZap(`Olá! Vim pelo catálogo online da MCS e quero consultar o produto ${p.codigo} (${p.nome}).`);
      return `<span class="muted">Sem estoque agora</span><a class="btn btn-linha" ${z ? `href="${z}" target="_blank" rel="noopener"` : `href="/produto/${encodeURIComponent(p.codigo)}"`}>Consultar</a>`;
    }
    const q = qtd(p.codigo);
    return `<strong class="co-preco">${p.precoDe ? `<s>${dinheiro(p.precoDe)}</s>` : ''}${dinheiro(p.preco)}${p.precoPix ? `<small>${dinheiro(p.precoPix)} no Pix</small>` : ''}</strong>${q ? passo(p.codigo, q, p.nome) : `<button type="button" class="btn co-add" data-mais="${esc(p.codigo)}" aria-label="Adicionar ${esc(p.nome)}">Adicionar</button>`}`;
  }

  // ---------- Etapa 1: catálogo ----------
  function pintarDeps() {
    $('co-deps').innerHTML = [{ nome: 'Todos', slug: '' }, ...dados.departamentos].map((d) => `<button type="button" data-dep="${esc(d.slug)}" aria-pressed="${d.slug === dep}">${esc(d.nome)}</button>`).join('');
  }
  function pintarLista() {
    const termos = limpo(busca).split(/\s+/).filter(Boolean);
    const grupos = dados.departamentos
      .filter((d) => !dep || d.slug === dep)
      .map((d) => ({ ...d, itens: d.itens.filter((p) => termos.every((t) => p.alvo.includes(t))) }))
      .filter((d) => d.itens.length);
    main.innerHTML = `
      ${temAtacado ? `<p class="co-dica"><strong>Compra com CNPJ?</strong> A partir de ${min} unidades do mesmo produto, os itens marcados com “Atacado” saem com preço menor. Ele aparece quando você informa o CNPJ, no final.</p>` : ''}
      ${grupos.map((d) => `<section class="co-dep"><h2>${esc(d.nome)}</h2><ul class="co-lista">${d.itens.map((p) => `<li>
        <a class="co-foto" href="/produto/${encodeURIComponent(p.codigo)}" tabindex="-1" aria-hidden="true">${p.imagem ? `<img src="${esc(p.imagem)}" alt="" loading="lazy" decoding="async">` : ''}</a>
        <div class="co-corpo"><h3><a href="/produto/${encodeURIComponent(p.codigo)}">${esc(p.nome)}</a></h3>
          <span class="co-cod">${esc([p.detalhe, `Cód. ${p.codigo}`].filter(Boolean).join(' · '))}${p.multiplo > 1 ? ` · vendido de ${p.multiplo} em ${p.multiplo}` : ''}</span>${p.atacado && p.compravel ? `<span class="co-atac">Atacado a partir de ${min} un.</span>` : ''}
          <div class="co-acao" data-acao="${esc(p.codigo)}">${acao(p)}</div></div></li>`).join('')}</ul></section>`).join('')
        || `<div class="vazio" style="margin:24px 0"><h2>Nenhum produto encontrado</h2><p class="muted">Tente outro nome ou o código.</p>${busca || dep ? '<button type="button" class="btn btn-linha" id="co-limpar">Ver todos os produtos</button>' : ''}</div>`}
      <footer class="co-pe">
        <nav><a href="/">Site da MCS</a><a href="/como-comprar">Como comprar</a><a href="/trocas-e-devolucoes">Trocas e devoluções</a><a href="/politica-de-privacidade">Privacidade</a><a href="/termos-de-uso">Termos de uso</a></nav>
        <p>${esc(site?.razaoSocial || 'MCS')}${site?.cnpj ? `, CNPJ ${esc(site.cnpj)}` : ''}${site?.versao ? `<br>Versão ${esc(site.versao)}` : ''}</p>
      </footer>`;
  }
  function barraCatalogo() {
    const n = unidades();
    $('co-barra').hidden = n === 0;
    if (n) $('co-barra-in').innerHTML = `<button type="button" class="btn btn-faixa co-ir" data-ir="pedido"><span>Ver pedido (${n} un.)</span><span>${dinheiro(soma())}</span></button>`;
  }

  // ---------- Etapa 2: pedido ----------
  async function conferir(documento) {
    const n = ++vez;
    const r = await post('/api/carrinho', { itens: carrinho.ler(), documento });
    if (n !== vez) return false;
    conferido = r;
    carrinho.gravar(r.itens.map((i) => ({ codigo: i.codigo, quantidade: i.quantidade })));
    return true;
  }
  function pintarPedido() {
    const c = conferido;
    if (!c.itens.length) {
      main.innerHTML = `${c.avisos.length ? `<div class="msg msg-info" style="margin-top:16px">${c.avisos.map(esc).join('<br>')}</div>` : ''}<div class="vazio" style="margin:24px 0"><h2>Seu pedido está vazio</h2><p class="muted">Escolha os produtos no catálogo e eles aparecem aqui.</p><button type="button" class="btn btn-faixa" data-ir="">Ver os produtos</button></div>`;
      $('co-barra').hidden = true;
      return;
    }
    main.innerHTML = `${c.avisos.length ? `<div class="msg msg-info" role="status" style="margin-top:16px">${c.avisos.map(esc).join('<br>')}</div>` : ''}
      <ul class="co-pedido">${c.itens.map((i) => {
        const falta = min - i.quantidade;
        const aviso = !i.temAtacado ? '' : falta <= 0 ? '<p class="ok">Quantidade de atacado para CNPJ</p>' : `<p>Com CNPJ, mais ${falta} un. para o atacado</p>`;
        return `<li>${i.imagem ? `<img src="${esc(i.imagem)}" alt="">` : '<span></span>'}<div><h2>${esc(i.nome)}</h2><span class="co-cod">Cód. ${esc(i.codigo)} · ${dinheiro(i.precoUnitario)} cada</span>
          <div class="co-acao">${passo(i.codigo, i.quantidade, i.nome)}<strong>${dinheiro(i.total)}</strong></div>${aviso}
          <button type="button" class="link-botao" data-tirar="${esc(i.codigo)}">Tirar do pedido</button></div></li>`;
      }).join('')}</ul>`;
    $('co-barra').hidden = false;
    $('co-barra-in').innerHTML = `<div class="co-total"><span>Total no varejo, sem frete</span><strong>${dinheiro(c.subtotal)}</strong></div>
      ${c.descontoPix > 0 ? `<div class="co-total ok"><span>Pagando no Pix</span><span>${dinheiro(c.subtotal - c.descontoPix)}</span></div>` : ''}
      ${c.ligada ? '<button type="button" class="btn btn-faixa co-ir" data-ir="dados">Continuar</button>' : '<p class="msg msg-info" style="margin:0">A compra pelo site ainda não está ligada. Fale com o nosso atendimento.</p>'}`;
  }

  // ---------- Etapa 3: dados ----------
  const docCompleto = () => digitos(cli.documento).length === (cli.tipo === 'cnpj' ? 14 : 11);
  const docAtual = () => (cli.tipo === 'cnpj' && docCompleto() ? digitos(cli.documento) : '');
  function formatarDoc(v) {
    const d = digitos(v).slice(0, cli.tipo === 'cnpj' ? 14 : 11);
    return cli.tipo === 'cnpj'
      ? d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2}\.\d{3})(\d)/, '$1.$2').replace(/^(\d{2}\.\d{3}\.\d{3})(\d)/, '$1/$2').replace(/(\/\d{4})(\d)/, '$1-$2')
      : d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, '$1-$2');
  }
  function pintarDados() {
    const pj = cli.tipo === 'cnpj';
    main.innerHTML = `<form class="co-dados" id="co-form" novalidate>
      <div id="co-msg"></div>
      <div class="co-tipo" role="group" aria-label="Tipo de compra">
        <button type="button" data-tipo="cpf" aria-pressed="${!pj}"><strong>Para mim</strong><span>CPF, varejo</span></button>
        <button type="button" data-tipo="cnpj" aria-pressed="${pj}"><strong>Para a empresa</strong><span>${temAtacado ? 'CNPJ, atacado' : 'CNPJ'}</span></button>
      </div>
      <div class="campo"><label for="co-doc">${pj ? 'CNPJ' : 'CPF'}</label><input id="co-doc" inputmode="numeric" autocomplete="off" placeholder="${pj ? '00.000.000/0000-00' : '000.000.000-00'}" value="${esc(formatarDoc(cli.documento))}"></div>
      <div id="co-empresa" role="status"></div>
      <div class="campo"><label for="co-nome">${pj ? 'Razão social' : 'Nome completo'}</label><input id="co-nome" autocomplete="${pj ? 'organization' : 'name'}" value="${esc(cli.nome)}"></div>
      <div class="campo"><label for="co-tel">WhatsApp</label><input id="co-tel" type="tel" autocomplete="tel" placeholder="(00) 00000-0000" value="${esc(cli.telefone)}"></div>
      <div class="campo"><label for="co-email">E-mail</label><input id="co-email" type="email" autocomplete="email" placeholder="voce@exemplo.com.br" value="${esc(cli.email)}"></div>
      <p class="co-cod">Usamos estes dados para o pedido e para falar com você sobre ele. <a href="/politica-de-privacidade" target="_blank" rel="noopener">Política de privacidade</a></p>
      <section class="co-resumo" id="co-resumo"></section></form>`;
    resumoDados();
  }
  function resumoDados() {
    const c = conferido;
    const at = c.atacado;
    $('co-empresa').innerHTML = cli.tipo === 'cnpj' && at ? `<div class="msg ${at.liberado ? 'msg-ok' : 'msg-info'}">${at.razaoSocial ? `<strong style="display:block">${esc(at.razaoSocial)}</strong>` : ''}${esc(at.mensagem)}</div>` : '';
    $('co-resumo').innerHTML = `<h2>Seu pedido</h2><ul>${c.itens.map((i) => `<li><span>${i.quantidade} × ${esc(i.nome)}<small class="${i.atacado ? 'ok' : ''}">${i.atacado ? 'Atacado' : 'Varejo'}, ${dinheiro(i.precoUnitario)} cada</small></span><strong>${dinheiro(i.total)}</strong></li>`).join('')}</ul>`;
    $('co-barra').hidden = false;
    $('co-barra-in').innerHTML = `${c.economia > 0 ? `<div class="co-total ok"><span>Economia no atacado</span><span>${dinheiro(c.economia)}</span></div>` : ''}
      <div class="co-total"><span>Total sem frete</span><strong>${dinheiro(c.subtotal)}</strong></div>
      ${c.descontoPix > 0 ? `<div class="co-total ok"><span>Pagando no Pix</span><span>${dinheiro(c.subtotal - c.descontoPix)}</span></div>` : ''}
      <button type="submit" form="co-form" class="btn btn-faixa co-ir">Ir para entrega e pagamento</button>`;
  }
  async function reconferir() {
    const doc = docAtual();
    if (doc && temAtacado) $('co-empresa').innerHTML = '<p class="muted" style="margin:0 0 16px">Consultando o CNPJ…</p>';
    try {
      if (!(await conferir(doc)) || etapa() !== 'dados') return;
      if (!conferido.itens.length || conferido.avisos.length) { location.hash = 'pedido'; return; }
      const razao = conferido.atacado?.razaoSocial;
      if (razao && !cli.nome.trim()) { cli.nome = razao; $('co-nome').value = razao; guardarCli(); }
      resumoDados();
    } catch (e) { erroDados(e.message); }
  }
  function erroDados(t, campo) {
    $('co-msg').innerHTML = t ? `<div class="msg msg-erro" role="alert">${esc(t)}</div>` : '';
    if (t) (campo ? $(campo) : $('co-msg')).scrollIntoView({ block: 'center' });
    if (campo) $(campo).focus({ preventScroll: true });
  }

  // ---------- Navegação ----------
  const etapa = () => ({ '#pedido': 'pedido', '#dados': 'dados' }[location.hash] || '');
  async function abrir() {
    const e = etapa();
    $('co-topo').hidden = !!e;
    $('co-topo-etapa').hidden = !e;
    $('co-titulo').textContent = { pedido: 'Seu pedido', dados: 'Seus dados' }[e] || '';
    document.title = `${e ? $('co-titulo').textContent : 'Catálogo online'} · ${site?.empresa || 'MCS'}`;
    if (!e) {
      vez++;
      pintarDeps(); pintarLista(); barraCatalogo();
      window.scrollTo(0, rolagem);
      return;
    }
    window.scrollTo(0, 0);
    $('co-barra').hidden = true;
    main.innerHTML = '<p class="muted" style="padding:24px 0">Conferindo preço e estoque…</p>';
    try {
      if (!(await conferir(e === 'dados' ? docAtual() : ''))) return;
      if (e === 'dados' && (!conferido.itens.length || conferido.avisos.length || !conferido.ligada)) { location.replace('#pedido'); return; }
      if (e === 'pedido') pintarPedido(); else pintarDados();
      $('co-titulo').focus({ preventScroll: true });
    } catch (err) {
      main.innerHTML = `<div class="msg msg-erro" role="alert" style="margin:24px 0">${esc(err.message)}</div><button type="button" class="btn btn-linha" id="co-repetir">Tentar de novo</button>`;
    }
  }
  window.addEventListener('hashchange', abrir);
  $('co-voltar').addEventListener('click', () => { location.hash = etapa() === 'dados' ? 'pedido' : ''; });

  let espera = 0;
  // Depois de mudar a quantidade: no catálogo só redesenha a linha; no pedido o servidor confere de novo.
  function depois(codigo, foco) {
    if (etapa() === 'pedido') {
      clearTimeout(espera);
      const l = carrinho.ler().find((i) => i.codigo === codigo);
      const campo = main.querySelector(`[data-qtd="${CSS.escape(codigo)}"]`);
      if (campo && l) campo.value = l.quantidade;
      espera = setTimeout(async () => {
        try {
          if (await conferir('') && etapa() === 'pedido') { pintarPedido(); if (foco) main.querySelector(`[data-${foco}="${CSS.escape(codigo)}"]`)?.focus({ preventScroll: true }); }
        } catch (e) { main.insertAdjacentHTML('afterbegin', `<div class="msg msg-erro" role="alert" style="margin-top:16px">${esc(e.message)}</div>`); }
      }, l ? 350 : 0);
      return;
    }
    const el = main.querySelector(`[data-acao="${CSS.escape(codigo)}"]`);
    if (el) { el.innerHTML = acao(porCodigo.get(codigo)); (foco && el.querySelector(`[data-${foco}]`) || el.querySelector('[data-mais]'))?.focus({ preventScroll: true }); }
    barraCatalogo();
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    const multiplo = (c) => porCodigo.get(c)?.multiplo || 1;
    if (d.mais !== undefined) { mudar(d.mais, qtd(d.mais) + multiplo(d.mais)); depois(d.mais, 'mais'); }
    else if (d.menos !== undefined) { mudar(d.menos, qtd(d.menos) - multiplo(d.menos)); depois(d.menos, 'menos'); }
    else if (d.tirar !== undefined) { mudar(d.tirar, 0); depois(d.tirar); }
    else if (d.ir !== undefined) { if (!etapa()) rolagem = window.scrollY; location.hash = d.ir; }
    else if (d.dep !== undefined) { dep = d.dep; pintarDeps(); pintarLista(); rolagem = 0; window.scrollTo(0, 0); $('co-deps').querySelector('[aria-pressed="true"]').focus(); }
    else if (d.tipo && d.tipo !== cli.tipo) { cli = { ...cli, tipo: d.tipo, documento: '', nome: '' }; guardarCli(); pintarDados(); reconferir(); $('co-doc').focus(); }
    else if (b.id === 'co-limpar') { busca = ''; dep = ''; $('co-q').value = ''; pintarDeps(); pintarLista(); }
    else if (b.id === 'co-repetir') abrir();
  });
  main.addEventListener('change', (e) => {
    const c = e.target.dataset.qtd;
    if (c === undefined) return;
    const m = porCodigo.get(c)?.multiplo || 1;
    mudar(c, Math.ceil((parseInt(e.target.value, 10) || 0) / m) * m);
    depois(c);
  });
  let esperaBusca = 0;
  $('co-q').addEventListener('input', (e) => { busca = e.target.value; clearTimeout(esperaBusca); esperaBusca = setTimeout(() => { pintarLista(); window.scrollTo(0, 0); }, 120); });
  main.addEventListener('input', (e) => {
    const chave = { 'co-doc': 'documento', 'co-nome': 'nome', 'co-tel': 'telefone', 'co-email': 'email' }[e.target.id];
    if (!chave) return;
    const antes = docAtual();
    if (chave === 'documento') {
      // Colou ou digitou um CNPJ no campo de CPF: troca o tipo sozinho.
      if (cli.tipo === 'cpf' && digitos(e.target.value).length === 14) { cli = { ...cli, tipo: 'cnpj', documento: digitos(e.target.value) }; guardarCli(); pintarDados(); reconferir(); return; }
      e.target.value = formatarDoc(e.target.value);
    }
    cli[chave] = e.target.value;
    guardarCli();
    if (chave === 'documento' && docAtual() !== antes) reconferir();
  });
  main.addEventListener('submit', (e) => {
    e.preventDefault();
    erroDados('');
    if (!docCompleto()) return erroDados(cli.tipo === 'cnpj' ? 'Informe o CNPJ com 14 números.' : 'Informe o CPF com 11 números.', 'co-doc');
    if (cli.tipo === 'cnpj' ? cli.nome.trim().length < 3 : cli.nome.trim().split(/\s+/).length < 2) return erroDados(cli.tipo === 'cnpj' ? 'Informe a razão social.' : 'Informe o nome completo.', 'co-nome');
    if (digitos(cli.telefone).length < 10) return erroDados('Informe o WhatsApp com DDD.', 'co-tel');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cli.email.trim())) return erroDados('E-mail inválido.', 'co-email');
    guardarCli();
    location.href = '/finalizar';
  });

  abrir();
})();
