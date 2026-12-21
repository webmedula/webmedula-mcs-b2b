// Partes comuns do site: cabeçalho, rodapé, botão de WhatsApp, cartão de produto e utilitários.
(function () {
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function api(url, opcoes) {
    const res = await fetch(url, opcoes);
    const dados = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(dados.erro || `Erro ${res.status}`), { status: res.status, dados });
    return dados;
  }

  // Logo oficial da MCS, o mesmo dos sistemas internos (500x125).
  const logo = (nome) => `<img class="marca-logo" src="/img/logo-mcs.png" width="152" height="38" alt="${esc(nome || 'MCS')}">`;

  // Icone do conjunto Phosphor, lido da cartela /img/icones.svg.
  const ic = (nome, classe = '') => `<svg class="ic${classe ? ` ${classe}` : ''}" aria-hidden="true"><use href="/img/icones.svg#${nome}"/></svg>`;

  const zapSvg = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.4-.2Z"/></svg>`;

  const dinheiro = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  // Carrinho: so codigos e quantidades, guardados no navegador. Preco e estoque valem sempre os do servidor.
  const carrinho = {
    ler() {
      try {
        const v = JSON.parse(localStorage.getItem('mcs-carrinho') || '[]');
        return Array.isArray(v) ? v.filter((i) => i && typeof i.codigo === 'string' && i.quantidade > 0) : [];
      } catch { return []; }
    },
    gravar(itens) {
      try { localStorage.setItem('mcs-carrinho', JSON.stringify(itens)); } catch { /* navegacao privada */ }
      carrinho.pintar();
    },
    por(codigo, quantidade) {
      const itens = carrinho.ler();
      const ja = itens.find((i) => i.codigo === codigo);
      if (ja) ja.quantidade += quantidade; else itens.push({ codigo, quantidade });
      carrinho.gravar(itens);
      contar({ tipo: 'carrinho' });
    },
    mudar(codigo, quantidade) {
      carrinho.gravar(carrinho.ler().map((i) => (i.codigo === codigo ? { codigo, quantidade } : i)).filter((i) => i.quantidade > 0));
    },
    limpar() { carrinho.gravar([]); carrinho.cupom(''); },
    // Cupom digitado no carrinho: só o código fica guardado; quem confere e calcula é o servidor.
    cupom(novo) {
      try {
        if (novo === undefined) return localStorage.getItem('mcs-cupom') || '';
        if (novo) localStorage.setItem('mcs-cupom', novo); else localStorage.removeItem('mcs-cupom');
      } catch { /* sem armazenamento */ }
      return novo || '';
    },
    total() { return carrinho.ler().reduce((s, i) => s + i.quantidade, 0); },
    pintar() {
      const n = carrinho.total();
      document.querySelectorAll('[data-carrinho-n]').forEach((el) => { el.textContent = n > 99 ? '99+' : String(n); el.hidden = n === 0; });
    },
  };

  let site = null;
  async function carregarSite() {
    if (!site) site = await api('/api/site').catch(() => ({ empresa: 'MCS', whatsapp: '', tiposCliente: [], categorias: [] }));
    return site;
  }

  function linkZap(texto) {
    if (!site?.whatsapp) return null;
    return `https://wa.me/${site.whatsapp}?text=${encodeURIComponent(texto || 'Olá! Vim pelo site da MCS.')}`;
  }

  function montarTopo(atual) {
    const el = document.getElementById('topo');
    if (!el) return;
    const q = new URLSearchParams(location.search).get('q') || '';
    const linhaAtual = new URLSearchParams(location.search).get('linha') || '';
    const item = (href, nome, chave) =>
      `<li><a href="${href}"${atual === chave ? ' aria-current="page"' : ''}>${nome}</a></li>`;
    const cats = site?.categorias || [];
    const zap = linkZap();
    el.outerHTML = `
      ${site?.demo ? '<div class="aviso-demo">Modo demonstração: os produtos abaixo são exemplos, não o catálogo real.</div>' : ''}
      <div class="faixa-topo"><div class="wrap">
        <span>Vendemos para você e para a sua empresa</span>
        <span class="faixa-links">
          ${zap ? `<a href="${zap}" target="_blank" rel="noopener">${ic('whatsapp-logo')}${site?.telefone ? esc(site.telefone) : 'WhatsApp'}</a>` : site?.telefone ? `<span>${esc(site.telefone)}</span>` : ''}
          ${site?.email ? `<a class="so-largo" href="mailto:${esc(site.email)}">${ic('envelope-simple')}${esc(site.email)}</a>` : ''}
          <a href="/como-comprar">Como comprar</a>
        </span>
      </div></div>
      <header class="topo">
        <div class="wrap topo-linha">
          <a class="marca" href="/" aria-label="Início, ${esc(site?.empresa || 'MCS')}">${logo(site?.empresa)}</a>
          <form class="busca" role="search" action="/catalogo">
            <label class="sr" for="busca-topo">Buscar produto</label>
            <input id="busca-topo" name="q" value="${esc(q)}" placeholder="Pesquisar produtos por nome, código ou referência" autocomplete="off">
            <button type="submit" aria-label="Buscar"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></button>
          </form>
          <div class="topo-acoes">
            ${site?.loja?.ligada
              ? `<a class="btn btn-linha so-largo" href="/cadastro">${ic('user')}<span>Criar cadastro</span></a>
                 <a class="btn btn-faixa btn-carrinho" href="/carrinho" aria-label="Carrinho">${ic('shopping-cart')}<span>Carrinho</span><b data-carrinho-n hidden>0</b></a>`
              : `<a class="btn btn-faixa" href="/cadastro">${ic('user')}<span>Criar cadastro</span></a>`}
          </div>
        </div>
        <nav class="menu" aria-label="Principal"><div class="wrap menu-linha">
          <details class="deptos"${atual === 'inicio' ? ' data-inicio' : ''}>
            <summary><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>Todos os departamentos</summary>
            <ul>${cats.map((c) => `<li><a href="/catalogo?linha=${encodeURIComponent(c.slug)}"${linhaAtual === c.slug ? ' aria-current="page"' : ''}>${esc(c.nome)}</a></li>`).join('') || '<li><a href="/catalogo">Catálogo completo</a></li>'}</ul>
          </details>
          <ul class="menu-links">
            ${item('/', 'Início', 'inicio')}
            ${item('/catalogo', 'Catálogo', 'catalogo')}
            ${item('/catalogo?ordenar=novidades', 'Lançamentos', 'novidades')}
            ${item('/catalogo?estoque=1', 'Com estoque', 'estoque')}
            ${item('/como-comprar', 'Como comprar', 'como')}
          </ul>
        </div></nav>
      </header>`;
    // Na página inicial (tela grande) a lista de departamentos fica aberta ao lado do banner, como numa loja.
    const dep = document.querySelector('.deptos');
    const largo = matchMedia('(min-width: 1000px)');
    const ajustar = () => { if (dep.hasAttribute('data-inicio')) dep.open = largo.matches; };
    ajustar();
    largo.addEventListener('change', ajustar);
    carrinho.pintar();
    document.addEventListener('click', (e) => { if (dep.open && !dep.contains(e.target) && !(dep.hasAttribute('data-inicio') && largo.matches)) dep.open = false; });
  }

  function montarRodape() {
    const el = document.getElementById('rodape');
    if (!el) return;
    const zap = linkZap();
    el.outerHTML = `
      <footer class="rodape">
        <div class="wrap">
          <div class="rodape-contato">
            <div><h2>Precisa de ajuda para escolher?</h2><p>Fale com o nosso time de suporte e vendas, de segunda a sexta em horário comercial.</p></div>
            <div class="rodape-contato-links">
              ${zap ? `<a href="${zap}" target="_blank" rel="noopener">${ic('whatsapp-logo')}<span><small>WhatsApp</small>${esc(site?.telefone || 'Chamar agora')}</span></a>` : ''}
              ${site?.email ? `<a href="mailto:${esc(site.email)}">${ic('envelope-simple')}<span><small>E-mail</small>${esc(site.email)}</span></a>` : ''}
            </div>
          </div>
          <div class="rodape-grade">
            <div>
              <a class="marca" href="/">${logo(site?.empresa)}</a>
              <p style="margin-top:14px">Vendemos para pessoas físicas e para empresas: do consumidor final a lojas, revendas e distribuidores.</p>
            </div>
            <div><h3>Catálogo</h3><ul>
              <li><a href="/catalogo">Todos os produtos</a></li>
              <li><a href="/catalogo?ordenar=novidades">Lançamentos</a></li>
              <li><a href="/catalogo?estoque=1">Com estoque</a></li></ul></div>
            <div><h3>Sua conta</h3><ul>
              <li><a href="/cadastro">Criar cadastro</a></li>
              <li><a href="/como-comprar">Como comprar</a></li>
              ${site?.loja?.ligada ? '<li><a href="/carrinho">Carrinho</a></li>' : ''}</ul></div>
            <div><h3>Atendimento</h3><ul>
              <li><strong>Suporte e vendas</strong></li>
              ${zap ? `<li><a href="${zap}" target="_blank" rel="noopener">WhatsApp${site?.telefone ? ` ${esc(site.telefone)}` : ''}</a></li>` : site?.telefone ? `<li>${esc(site.telefone)}</li>` : ''}
              ${site?.email ? `<li><a href="mailto:${esc(site.email)}">${esc(site.email)}</a></li>` : ''}
              <li>Segunda a sexta, horário comercial</li></ul></div>
          </div>
          <nav class="rodape-politicas" aria-label="Políticas da loja">
            <a href="/trocas-e-devolucoes">Trocas, devoluções e reembolso</a>
            <a href="/politica-de-privacidade">Política de privacidade</a>
            <a href="/termos-de-uso">Termos de uso</a>
          </nav>
          <div class="rodape-base">
            <span>${esc(site?.razaoSocial || site?.empresa || 'MCS')}${site?.cnpj ? `, CNPJ ${esc(site.cnpj)}` : ''}${site?.endereco ? `<br>${esc(site.endereco)}` : ''}</span>
            <span>Venda para pessoa física e jurídica${site?.versao ? `<br><small style="opacity:.6">Versão ${esc(site.versao)}</small>` : ''}</span>
          </div>
        </div>
      </footer>
      ${zap && !site?.chat ? `<a class="zap" href="${zap}" target="_blank" rel="noopener">${zapSvg}<span>WhatsApp</span></a>` : ''}`;
    if (site?.chat) montarChat();
  }

  // v39: chat "Tire sua dúvida". Quem responde é a IA do bot de perguntas (o mesmo do Mercado Livre).
  // A conversa fica só nesta aba do navegador (sessionStorage) e segue quando a pessoa troca de página.
  function montarChat() {
    if (document.getElementById('chat')) return;
    const guardar = (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };
    const ler = (k, padrao) => { try { return JSON.parse(sessionStorage.getItem(k) || 'null') ?? padrao; } catch { return padrao; } };
    let sessao = ler('mcs-chat-sessao', '');
    if (!sessao) { sessao = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; guardar('mcs-chat-sessao', sessao); }
    let msgs = ler('mcs-chat', []);
    const m = location.pathname.match(/^\/produto\/([^/]+)/);
    const codigo = m ? decodeURIComponent(m[1]) : '';
    const sugestoes = codigo
      ? ['Serve no meu veículo?', 'Qual o prazo de entrega?', 'Quais as formas de pagamento?']
      : ['Quais as formas de pagamento?', 'Como funciona o frete?', 'Vocês vendem para empresa?'];

    const raiz = document.createElement('div');
    raiz.id = 'chat';
    raiz.innerHTML = `
      <button class="chat-abrir" type="button" aria-expanded="false" aria-controls="chat-painel">${ic('chat-circle-dots')}<span>Tire sua dúvida</span></button>
      <section class="chat-painel" id="chat-painel" role="dialog" aria-label="Tire sua dúvida" hidden>
        <header class="chat-topo">
          <span class="chat-avatar">${ic('chat-circle-dots')}</span>
          <span class="chat-titulo"><b>Atendimento MCS</b><small>Assistente virtual · responde na hora</small></span>
          <button class="chat-fechar" type="button" aria-label="Fechar">${ic('x')}</button>
        </header>
        <div class="chat-msgs" aria-live="polite"></div>
        <div class="chat-sugestoes"></div>
        <form class="chat-form">
          <label class="sr" for="chat-texto">Sua dúvida</label>
          <textarea id="chat-texto" rows="1" maxlength="600" placeholder="Escreva sua dúvida…" required></textarea>
          <button class="chat-enviar" type="submit" aria-label="Enviar">${ic('arrow-right')}</button>
        </form>
        <a class="chat-zap" target="_blank" rel="noopener">${zapSvg}<span>Prefere falar com uma pessoa? WhatsApp</span></a>
        <p class="chat-aviso">Respostas automáticas. Para confirmar pedido, troca ou compra em quantidade, fale com a equipe.</p>
      </section>`;
    document.body.appendChild(raiz);
    const $ = (s) => raiz.querySelector(s);
    const painel = $('.chat-painel');
    const abrir = $('.chat-abrir');
    const lista = $('.chat-msgs');
    const campo = $('#chat-texto');

    function resumoZap() {
      const ult = msgs.filter((x) => x.de === 'cliente').slice(-3).map((x) => `"${x.texto}"`).join(' ');
      const onde = codigo ? ` Produto: ${codigo}.` : '';
      return `Olá! Vim pelo site da MCS.${onde}${ult ? ` Minha dúvida: ${ult}` : ''}`;
    }
    function pintar() {
      const ola = `<div class="chat-msg ia"><p>Olá! Sou o assistente da MCS. ${codigo ? 'Pode perguntar sobre este produto: medidas, compatibilidade, entrega ou pagamento.' : 'Pergunte sobre produtos, entrega, pagamento ou como comprar.'}</p></div>`;
      lista.innerHTML = ola + msgs.map((x) => {
        const prods = (x.produtos || []).map((p) => `<a class="chat-prod" href="/produto/${encodeURIComponent(p.codigo)}">${p.imagem ? `<img src="${esc(p.imagem)}" alt="" loading="lazy">` : '<span></span>'}<span><b>${esc(p.nome)}</b>${p.preco != null ? `<small>${dinheiro(p.preco)}</small>` : ''}</span></a>`).join('');
        const zap = x.humano && linkZap(resumoZap()) ? `<a class="btn btn-zap chat-msg-zap" href="${linkZap(resumoZap())}" target="_blank" rel="noopener">${zapSvg}Falar com a equipe</a>` : '';
        return `<div class="chat-msg ${x.de === 'ia' ? 'ia' : 'cliente'}${x.erro ? ' erro' : ''}"><p>${esc(x.texto)}</p>${prods}${zap}</div>`;
      }).join('') + (raiz.dataset.pensando ? '<div class="chat-msg ia pensando" aria-label="Digitando"><span></span><span></span><span></span></div>' : '');
      $('.chat-sugestoes').innerHTML = msgs.length ? '' : sugestoes.map((t) => `<button type="button">${esc(t)}</button>`).join('');
      const z = linkZap(resumoZap());
      $('.chat-zap').hidden = !z;
      if (z) $('.chat-zap').href = z;
      lista.scrollTop = lista.scrollHeight;
    }
    function mostrar(aberto) {
      painel.hidden = !aberto;
      abrir.setAttribute('aria-expanded', String(aberto));
      raiz.classList.toggle('aberto', aberto);
      guardar('mcs-chat-aberto', aberto);
      if (aberto) { pintar(); setTimeout(() => campo.focus(), 50); }
    }
    async function enviar(textoPergunta) {
      const t = textoPergunta.trim();
      if (!t || raiz.dataset.pensando) return;
      const historico = msgs.slice(-10).map((x) => ({ de: x.de, texto: x.texto }));
      msgs.push({ de: 'cliente', texto: t });
      guardar('mcs-chat', msgs);
      raiz.dataset.pensando = '1';
      campo.value = '';
      pintar();
      try {
        const r = await api('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pergunta: t, sessao, pagina: document.title, codigo, historico }) });
        msgs.push({ de: 'ia', texto: r.resposta, humano: r.precisaHumano, produtos: r.produtos });
      } catch (e) {
        msgs.push({ de: 'ia', texto: e.message || 'Não consegui responder agora. Fale com a nossa equipe pelo WhatsApp.', humano: true, erro: true });
      }
      delete raiz.dataset.pensando;
      msgs = msgs.slice(-30);
      guardar('mcs-chat', msgs);
      pintar();
    }

    abrir.addEventListener('click', () => mostrar(painel.hidden));
    $('.chat-fechar').addEventListener('click', () => { mostrar(false); abrir.focus(); });
    raiz.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !painel.hidden) { mostrar(false); abrir.focus(); } });
    $('.chat-sugestoes').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) enviar(b.textContent); });
    $('.chat-form').addEventListener('submit', (e) => { e.preventDefault(); enviar(campo.value); });
    campo.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(campo.value); } });
    campo.addEventListener('input', () => { campo.style.height = 'auto'; campo.style.height = `${Math.min(campo.scrollHeight, 120)}px`; });
    if (ler('mcs-chat-aberto', false) && matchMedia('(min-width: 700px)').matches) mostrar(true);
  }

  function cartao(p) {
    const foto = p.imagens[0]
      ? `<img src="${esc(p.imagens[0])}" alt="" loading="lazy">`
      : '<span class="sem-foto">Foto em breve</span>';
    const d = p.disponibilidade;
    return `
      <a class="produto" href="/produto/${encodeURIComponent(p.codigo)}">
        ${p.seloPreco && p.preco != null && p.compravel ? `<span class="selo selo-oferta">${esc(p.seloPreco)}</span>` : p.lancamento ? '<span class="selo">Novo</span>' : ''}
        <div class="produto-foto">${foto}</div>
        <div class="produto-corpo">
          <span class="produto-linha">${esc(p.linha)}</span>
          <span class="produto-nome">${esc(p.nome)}</span>
          <span class="produto-codigo">Cód. ${esc(p.codigo)}</span>
          <div class="produto-rodape">
            <span class="disp disp-${d.faixa}">${esc(d.rotulo)}${d.quantidade != null ? ` (${d.quantidade})` : ''}</span>
            ${p.preco != null && p.compravel ? `<span class="produto-preco">${p.precoDe ? `<s>${dinheiro(p.precoDe)}</s>` : ''}${dinheiro(p.preco)}</span>` : `<span class="preco-fechado">Ver produto${ic('arrow-right')}</span>`}
          </div>
        </div>
      </a>`;
  }

  // Revela elementos [data-revela] quando entram na tela. Sem suporte ou com movimento reduzido, tudo já aparece.
  function revelar(raiz = document) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
    document.documentElement.classList.add('js-revela');
    const obs = new IntersectionObserver((ents) => {
      for (const e of ents) if (e.isIntersecting) { e.target.classList.add('visivel'); obs.unobserve(e.target); }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    raiz.querySelectorAll('[data-revela]:not(.visivel)').forEach((el) => obs.observe(el));
  }

  // Contagem de visitas própria: sem cookies, só a página, de onde veio e o aparelho (somados por dia).
  function contar(dados) {
    try {
      const corpo = JSON.stringify(dados);
      if (navigator.sendBeacon) navigator.sendBeacon('/api/visita', new Blob([corpo], { type: 'application/json' }));
      else fetch('/api/visita', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: corpo, keepalive: true }).catch(() => undefined);
    } catch { /* a contagem nunca atrapalha a página */ }
  }

  // Google Analytics e Clarity: só existem se configurados (GA4_ID, CLARITY_ID) e só carregam depois do aceite.
  function carregarMedicao(m) {
    if (m.ga4) {
      const sc = document.createElement('script');
      sc.async = true;
      sc.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(m.ga4)}`;
      document.head.appendChild(sc);
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag('js', new Date());
      window.gtag('config', m.ga4);
    }
    if (m.clarity) {
      window.clarity = window.clarity || function () { (window.clarity.q = window.clarity.q || []).push(arguments); };
      const sc = document.createElement('script');
      sc.async = true;
      sc.src = `https://www.clarity.ms/tag/${encodeURIComponent(m.clarity)}`;
      document.head.appendChild(sc);
    }
  }
  function medicao() {
    const m = site?.medicao;
    if (!m || (!m.ga4 && !m.clarity)) return;
    let escolha = '';
    try { escolha = localStorage.getItem('mcs-cookies') || ''; } catch { /* sem armazenamento */ }
    if (escolha === 'sim') return carregarMedicao(m);
    if (escolha === 'nao') return;
    const aviso = document.createElement('div');
    aviso.className = 'cookies';
    aviso.setAttribute('role', 'dialog');
    aviso.setAttribute('aria-label', 'Aviso de cookies');
    aviso.innerHTML = `<p>Usamos cookies de medição (${[m.ga4 && 'Google Analytics', m.clarity && 'Microsoft Clarity'].filter(Boolean).join(' e ')}) para entender como o site é usado e melhorar a sua experiência. Você pode recusar e continuar navegando normalmente. <a href="/politica-de-privacidade">Política de privacidade</a></p>
      <div><button class="btn btn-linha btn-pequeno" data-c="nao">Recusar</button><button class="btn btn-faixa btn-pequeno" data-c="sim">Aceitar</button></div>`;
    aviso.addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      try { localStorage.setItem('mcs-cookies', b.dataset.c); } catch { /* sem armazenamento */ }
      aviso.remove();
      if (b.dataset.c === 'sim') carregarMedicao(m);
    });
    document.body.appendChild(aviso);
  }

  async function iniciar(atual) {
    const q = new URLSearchParams(location.search);
    contar({ tipo: 'pagina', caminho: location.pathname, referencia: document.referrer, campanha: q.get('utm_source') || (q.get('gclid') ? 'google' : q.get('fbclid') ? 'facebook' : '') });
    await carregarSite();
    montarTopo(atual);
    montarRodape();
    medicao();
    // Textos que mudam quando a compra pelo site está ligada.
    const ligada = !!site?.loja?.ligada;
    document.querySelectorAll('[data-loja]').forEach((el) => { el.hidden = (el.dataset.loja === 'sim') !== ligada; });
    // Sombra no cabecalho fixo depois que a pagina rola (sem ouvir o evento de rolagem).
    const topo = document.querySelector('.topo');
    if (topo && 'IntersectionObserver' in window) {
      const marco = document.createElement('div');
      marco.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:120px;pointer-events:none';
      document.body.prepend(marco);
      new IntersectionObserver(([e]) => topo.classList.toggle('rolou', !e.isIntersecting)).observe(marco);
    }
    return site;
  }

  window.MCS = { esc, api, iniciar, cartao, linkZap, revelar, ic, dinheiro, carrinho, get site() { return site; } };
})();
