(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CHAVE = 'mcs-painel-senha';
  let senha = '';
  try { senha = sessionStorage.getItem(CHAVE) || ''; } catch {}

  async function api(url, opcoes = {}) {
    const res = await fetch(url, { ...opcoes, headers: { 'x-admin-key': senha, ...(opcoes.headers || {}) } });
    const tipo = res.headers.get('content-type') || '';
    const dados = tipo.includes('json') ? await res.json().catch(() => ({})) : await res.text();
    if (res.status === 401) { sair(); throw new Error(dados.erro || 'Senha incorreta.'); }
    if (!res.ok) throw new Error(dados.erro || `Erro ${res.status}`);
    return dados;
  }

  const quando = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca');
  const aviso = (tipo, texto) => { $('aviso').innerHTML = texto ? `<div class="msg msg-${tipo}">${texto}</div>` : ''; };

  function sair() {
    if (senha.startsWith('s_')) fetch('/api/painel/sair', { method: 'POST', headers: { 'x-admin-key': senha } }).catch(() => {});
    senha = '';
    $('quem').hidden = true;
    try { sessionStorage.removeItem(CHAVE); } catch {}
    $('app').hidden = true; $('entrar').hidden = false; $('sair').hidden = true;
  }
  $('sair').addEventListener('click', sair);

  $('entrar').addEventListener('submit', async (e) => {
    e.preventDefault();
    const usuario = $('usuario').value.trim();
    try {
      if (usuario) {
        const res = await fetch('/api/painel/entrar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usuario, senha: $('senha').value }) });
        const dados = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(dados.erro || `Erro ${res.status}`);
        senha = dados.token;
      } else senha = $('senha').value;
      $('senha').value = '';
      const s = await api('/api/painel/status');
      try { sessionStorage.setItem(CHAVE, senha); } catch {}
      abrir(s);
    } catch (err) {
      $('entrar-msg').innerHTML = `<div class="msg msg-erro">${esc(err.message)}</div>`;
    }
  });

  // ---------- Abas ----------
  document.querySelector('.abas').addEventListener('click', (e) => {
    const b = e.target.closest('[data-aba]');
    if (b) { mostrar(b.dataset.aba); menuCelular(false); window.scrollTo(0, 0); }
  });
  // No celular o menu lateral fica recolhido atrás do botão "Menu".
  function menuCelular(aberto) {
    $('menu-lado').classList.toggle('aberto', aberto);
    $('menu-abrir').setAttribute('aria-expanded', String(aberto));
  }
  $('menu-abrir').addEventListener('click', () => menuCelular(!$('menu-lado').classList.contains('aberto')));
  function mostrar(aba) {
    if (!document.querySelector(`[data-painel="${CSS.escape(aba)}"]`) || ((aba === 'usuarios' || aba === 'pesotiny') && !souAdmin)) aba = 'geral';
    document.querySelectorAll('[data-aba]').forEach((b) => {
      const ativo = b.dataset.aba === aba;
      b.setAttribute('aria-selected', String(ativo));
      if (ativo) { b.setAttribute('aria-current', 'page'); $('menu-atual').textContent = b.firstChild.textContent.trim(); } else b.removeAttribute('aria-current');
    });
    document.querySelectorAll('[data-painel]').forEach((s) => (s.hidden = s.dataset.painel !== aba));
    history.replaceState(null, '', `#${aba}`);
    if (aba === 'geral') geral();
    if (aba === 'produtos') produtos();
    if (aba === 'cadastros') cadastros();
    if (aba === 'pedidos') pedidos();
    if (aba === 'encomendas') encomendas();
    if (aba === 'abandonados') abandonados();
    if (aba === 'contatos') contatosChat();
    if (aba === 'visitas') visitas();
    if (aba === 'escolher') escolherAba();
    if (aba === 'precos') precosAba();
    if (aba === 'usuarios') usuariosAba();
    if (aba === 'pesotiny') pesoTinyAba();
  }

  let souAdmin = false;
  function abrir(s) {
    souAdmin = s?.eu?.papel === 'admin';
    document.querySelectorAll('[data-so-admin]').forEach((el) => (el.hidden = !souAdmin));
    if (s?.eu) { $('quem').textContent = s.eu.nome; $('quem').hidden = false; }
    $('entrar').hidden = true; $('app').hidden = false; $('sair').hidden = false;
    if (new URLSearchParams(location.search).get('tiny') === 'ok') aviso('ok', 'Tiny conectado. A primeira sincronização começou e pode levar alguns minutos.');
    mostrar((location.hash || '#geral').slice(1) || 'geral');
  }

  // ---------- Visão geral ----------
  let relogio = null;
  let versaoDaTela = null;
  fetch('/api/site').then((r) => r.json()).then((d) => { if (d?.versao && !$('versao-topo').textContent) $('versao-topo').textContent = d.versao; }).catch(() => {});
  async function geral() {
    const s = await api('/api/painel/status').catch((e) => (aviso('erro', esc(e.message)), null));
    if (!s) return;
    $('n-pend').textContent = s.totais.cadastrosPendentes ? String(s.totais.cadastrosPendentes) : '';
    $('n-ped').textContent = s.totais.pedidosForaDoTiny ? String(s.totais.pedidosForaDoTiny) : '';
    $('n-aba').textContent = s.totais.abandonadosAbertos ? String(s.totais.abandonadosAbertos) : '';
    $('n-cont').textContent = s.totais.contatosChatNovos ? String(s.totais.contatosChatNovos) : '';
    $('n-enc').textContent = s.totais.encomendasNovas ? String(s.totais.encomendasNovas) : '';
    // O servidor foi atualizado com esta aba aberta: recarrega para pegar a tela nova.
    if (versaoDaTela && s.versao !== versaoDaTela) { location.reload(); return; }
    versaoDaTela = s.versao;
    $('versao-topo').textContent = s.versao;
    const t = s.tiny.authenticated;
    const sy = s.sync;
    document.querySelector('[data-painel="geral"]').innerHTML = `
      ${s.demo ? '<div class="msg msg-info">Modo demonstração: o site mostra produtos de exemplo porque o Tiny ainda não foi conectado e sincronizado.</div>' : ''}
      <div class="cartoes">
        <div class="cartao-num"><strong>${s.totais.visiveis}</strong><span>produtos no site</span></div>
        <div class="cartao-num"><strong>${s.totais.noPortal}</strong><span>produtos lidos do Tiny</span></div>
        <div class="cartao-num"><strong>${s.totais.semFoto}</strong><span>no site sem foto</span></div>
        <div class="cartao-num"><strong>${s.totais.semAplicacao}</strong><span>no site sem aplicação</span></div>
        <div class="cartao-num"><strong>${s.totais.cadastrosPendentes}</strong><span>cadastros esperando análise</span></div>
      </div>
      <div class="form-caixa" style="display:grid;gap:10px;margin-bottom:16px">
        <div><strong>Venda pelo site</strong>: ${s.loja.ligada ? '<span class="tag tag-ok">ligada</span>' : '<span class="tag tag-nao">desligada</span>'} ${s.loja.ligada ? '' : 'O site segue só como catálogo, sem preço e sem carrinho.'}</div>
        ${s.loja.falta.length && !s.demo ? `<div>Falta configurar no Easypanel: <ul style="margin:6px 0 0">${s.loja.falta.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>` : ''}
        <div>Preço: ${s.loja.precoBase === 'tiny' ? 'preço de venda do cadastro do Tiny' : `<strong>${s.loja.desconto}%</strong> abaixo do anúncio do Mercado Livre; produto sem anúncio usa o preço do Tiny`}. <strong>${s.totais.comPreco}</strong> de ${s.totais.visiveis} produtos do site têm preço (${s.totais.comPrecoMl} com anúncio no Mercado Livre). Descontos e cupons ficam na aba Preços e descontos.</div>
        ${s.loja.ligada ? `<div>Pagamento: ${s.loja.pagamentoNoSite ? '<span class="tag tag-ok">dentro do site</span> cartão e Pix na página do pedido (Checkout Transparente).' : '<span class="tag tag-nao">na tela do Mercado Pago</span> Para pagar dentro do site, crie <strong>MP_PUBLIC_KEY</strong> no Easypanel com a Public Key de produção e implante de novo.'}${s.loja.avisoPublicKey ? ` <span style="color:var(--alerta)">${esc(s.loja.avisoPublicKey)}</span>` : ''}</div>` : ''}
        <div>Pedido pago no Tiny: ${s.loja.tinyPedidos ? `entra sozinho, ${s.loja.tinySituacao === 3 ? 'como aprovado' : 'em aberto'}${s.loja.tinyCanal ? ', no canal do site' : ' <span style="color:var(--alerta)">sem canal de venda (falta TINY_ECOMMERCE_ID)</span>'}` : 'desligado (TINY_PEDIDOS=false), lance à mão'}.</div>
        <div><strong>${s.totais.pedidosPagos}</strong> pedido(s) pago(s)${s.totais.pedidosForaDoTiny ? `, <strong style="color:var(--alerta)">${s.totais.pedidosForaDoTiny} ainda fora do Tiny</strong>` : ''} · <strong>${s.totais.encomendasNovas}</strong> pedido(s) de encomenda esperando retorno.</div>
      </div>
      <div class="form-caixa" style="display:grid;gap:12px">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center">
          <div><strong>Tiny</strong>: ${t ? '<span class="tag tag-ok">conectado</span>' : '<span class="tag tag-nao">não conectado</span>'}</div>
          <button class="btn btn-escuro btn-pequeno" id="conectar">${t ? 'Reconectar Tiny' : 'Conectar Tiny'}</button>
        </div>
        <div>Catálogo sincronizado em <strong>${quando(sy.ultimoCatalogo)}</strong> (a cada ${s.regras.syncProdutosHoras} h). Estoque em <strong>${quando(sy.ultimoEstoque)}</strong> (a cada ${s.regras.syncEstoqueMinutos} min).</div>
        ${s.regras.tiposOcultos?.length || s.regras.nomesOcultos?.length || s.regras.codigosPermitidos?.length ? `<div>Fora do portal: <strong>${sy.ignorados ?? 0}</strong> produto(s) ativos do Tiny não são sincronizados${s.regras.tiposOcultos.length ? ` (tipos ${esc(s.regras.tiposOcultos.join(', '))})` : ''}${s.regras.nomesOcultos.length ? ` (nomes que começam com ${esc(s.regras.nomesOcultos.join(', '))})` : ''}${s.regras.codigosPermitidos?.length ? ` (só entram códigos que começam com ${esc(s.regras.codigosPermitidos.join(', '))})` : ''}. O número atualiza a cada sincronização.</div>` : ''}
${sy.variacoesLidas != null ? `<div>Variações: <strong>${sy.variacoesLidas}</strong> variação(ões) de cor ou medida lidas dos produtos com variações do Tiny (cada uma casa com o anúncio pelo SKU dela).</div>` : ''}
${s.totais.frete ? `<div>Peso no frete: <strong>${s.totais.frete.pesoDoMl}</strong> do anúncio do ML, ${s.totais.frete.pesoDoTiny} do Tiny, ${s.totais.frete.semPeso} sem peso (usa o pacote padrão). Medidas completas do anúncio: ${s.totais.frete.medidasDoMl}.${s.totais.frete.ligado ? '' : ' <span class="tag tag-nao">anúncio desligado (B2B_MEDIDAS_ML=false)</span>'}</div>` : ''}
        <div>Fotos: <strong>${s.totais.visiveis - s.totais.semFoto}</strong> de ${s.totais.visiveis} produtos do site estão com foto (${s.totais.comFotoNoTiny ?? 0} têm foto no cadastro do Tiny).</div>
        ${s.regras.categoriaSite ? `<div>Categoria do site: ${/^\s*(\*|todas)\s*$/i.test(s.regras.categoriaSite) ? 'entra todo produto que tem categoria preenchida no Tiny.' : `só entram produtos destas categorias do Tiny (e das subcategorias delas): <strong>${esc(s.regras.categoriaSite.split(';').map((n) => n.trim()).filter(Boolean).join(' · '))}</strong>.`} <strong>${sy.foraCategoria ?? 0}</strong> produto(s) ativos ficaram de fora. Produto sem anúncio no Mercado Livre usa o preço de venda do Tiny.</div>` : ''}
        ${s.regras.soComAnuncio ? (s.regras.categoriaSite ? `<div>Mercado Livre: todo produto com anúncio ativo no Mercado Livre entra no site, mesmo sem categoria no Tiny e mesmo sendo kit.</div>` : `<div>Só com anúncio: <strong>${sy.semAnuncio ?? 0}</strong> produto(s) ativos do Tiny ficaram de fora por não terem anúncio ativo no Mercado Livre com o mesmo SKU.</div>`) : ''}
        <div>Anúncios do Mercado Livre: ${s.totais.anunciosLigados ? `<strong>${s.totais.comAnuncio ?? 0}</strong> produto(s) do site casaram com um anúncio (pelo SKU ou pela ligação feita no Tiny).${sy.anunciosErro ? ` <span style="color:var(--alerta)">Última leitura falhou: ${esc(sy.anunciosErro)}</span>` : ''}` : '<span class="tag tag-nao">não ligado</span> (faltam as variáveis ML_ANALYTICS_URL e ML_ANALYTICS_KEY)'}</div>
        ${sy.rodando ? `<div class="msg msg-info" style="margin:0">Sincronizando ${esc(sy.rodando)}${sy.fase === 'anuncios' ? ' (lendo os anúncios do Mercado Livre)' : sy.fase === 'variacoes' ? ' (lendo as variações dos produtos)' : ''}… ${sy.lidosNoTiny ? `${sy.lidosNoTiny} na lista do Tiny. ` : ''}${sy.detalhesLidos ? `${sy.detalhesLidos} detalhe(s) lidos até agora.` : ''}${sy.ignorados ? ` ${sy.ignorados} deixados de fora.` : ''}</div>` : ''}
        ${sy.ultimoErro ? `<div class="msg msg-erro" style="margin:0">Último erro: ${esc(sy.ultimoErro)}</div>` : ''}
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-faixa btn-pequeno" data-sync="catalogo" ${!t || sy.rodando ? 'disabled' : ''}>Sincronizar tudo agora</button>
          <button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-sync="estoque" ${!t || sy.rodando ? 'disabled' : ''}>Só o estoque</button>
          ${s.regras.categoriaSite ? `<button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-sync="completo" ${!t || sy.rodando ? 'disabled' : ''} title="Confere de novo a categoria de todos os produtos do Tiny. Demora mais.">Reler categorias do Tiny</button>` : ''}
          ${sy.rodando ? '<button class="btn btn-escuro btn-pequeno" id="parar">Parar sincronização</button>' : ''}
          <button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" id="raiox">Raio-x do catálogo</button>
          ${s.totais.anunciosLigados ? '<button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" id="anfora">Anúncios do ML que não entraram</button>' : ''}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <input id="amostra-busca" placeholder="Código ou parte do nome do produto" style="flex:1;min-width:220px;padding:8px 10px;border:1px solid #cfd3d8;border-radius:8px">
          <button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" id="amostra" ${!t ? 'disabled' : ''}>Ver amostra do Tiny</button>
        </div>
        <div id="raiox-saida" hidden></div>
        <div id="anfora-saida" hidden></div>
        <pre id="amostra-saida" hidden style="margin:0;max-height:360px;overflow:auto;background:#f6f7f7;border:1px solid #e3e5e8;border-radius:8px;padding:12px;font-size:.8rem;white-space:pre-wrap;word-break:break-all"></pre>
        <p class="muted" style="margin:0;font-size:.88rem">O portal só lê o Tiny. Regras: ${s.regras.visibilidade === 'manual' ? 'só aparecem produtos ligados aqui' : 'todo produto ativo aparece, salvo os que você desligar'}${s.regras.categorias.length ? `; categorias: ${esc(s.regras.categorias.join(', '))}` : ''}; estoque mostrado em ${s.regras.estoqueExibicao === 'numero' ? 'número' : 'faixas'}. Versão ${esc(s.versao)}.</p>
        ${(s.novidades || []).length ? `<div class="form-caixa" style="margin-top:16px"><h3 style="margin:0 0 8px">Novidades das últimas versões</h3>${s.novidades.map((n) => `<div style="margin:0 0 8px"><strong>${esc(n.versao)}</strong> <span class="muted">(${esc(n.data.split('-').reverse().join('/'))})</span><ul style="margin:4px 0 0 18px;padding:0">${n.itens.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('')}</div>` : ''}
      </div>`;
    $('conectar').onclick = async () => {
      try { const r = await api('/api/painel/tiny/login-url', { method: 'POST' }); location.href = r.url; } catch (e) { aviso('erro', esc(e.message)); }
    };
    if ($('parar')) $('parar').onclick = async () => {
      $('parar').disabled = true;
      try { await api('/api/painel/sync/parar', { method: 'POST' }); aviso('ok', 'Parando. O que já foi lido fica salvo e a próxima sincronização continua de onde parou.'); setTimeout(geral, 2500); } catch (e) { aviso('erro', esc(e.message)); }
    };
    $('raiox').onclick = async () => {
      const saida = $('raiox-saida');
      saida.hidden = false;
      try {
        const r = await api('/api/painel/raiox');
        const tabela = (titulo, linhas) => `<div><strong>${titulo}</strong><div style="font-size:.88rem;margin-top:6px">${linhas.map((l) => l.exemplos?.length
          ? `<details style="border-bottom:1px solid #eceef0;padding:4px 0"><summary style="cursor:pointer;display:flex;justify-content:space-between;gap:8px"><span>${esc(l.nome)}</span><span>${l.total}</span></summary><ul style="margin:6px 0 6px 16px;padding:0;color:#555">${l.exemplos.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>`
          : `<div style="display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid #eceef0;padding:4px 0"><span>${esc(l.nome)}</span><span>${l.total}</span></div>`).join('')}</div></div>`;
        saida.innerHTML = `<div class="msg msg-info" style="margin:0 0 12px">Ativos no Tiny: <strong>${r.ativos}</strong>. Sem código: <strong>${r.semCodigo}</strong>. Sem categoria: <strong>${r.semCategoria}</strong>. Com foto no Tiny: <strong>${r.comFotoNoTiny}</strong>. Com anúncio no ML: <strong>${r.comAnuncio ?? 0}</strong>. Com foto (Tiny ou anúncio): <strong>${r.comFoto ?? 0}</strong>. Com " - " no nome (provável variação): <strong>${r.comTracoNoNome}</strong>.</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:20px">${tabela('Por tipo', r.tipos)}${tabela('Por departamento (menu do site)', r.departamentos || [])}${tabela('Por categoria (25 maiores)', r.categorias)}${tabela('Como o nome começa (clique para ver exemplos)', r.inicios)}${tabela('Como o código começa (clique para ver exemplos)', r.codigos || [])}</div>`;
      } catch (e) { saida.textContent = `Não consegui montar: ${e.message}`; }
    };
    if ($('anfora')) $('anfora').onclick = async () => {
      const saida = $('anfora-saida');
      saida.hidden = false;
      saida.innerHTML = '<div class="msg msg-info" style="margin:0">Lendo os anúncios no Mercado Livre. A primeira leitura pode levar mais de um minuto…</div>';
      try {
        const r = await api('/api/painel/anuncios-fora');
        saida.innerHTML = `<div class="msg msg-info" style="margin:0 0 12px">${r.anuncios != null ? `Anúncios ativos no Mercado Livre: <strong>${r.anuncios}</strong>. ` : ''}Viraram produto no site: <strong>${r.entraram}</strong>. Ficaram de fora: <strong>${r.fora.length}</strong>.${r.repetidos ? ` Outros <strong>${r.repetidos}</strong> são anúncios repetidos de um produto que já conta acima.` : ''}${r.semSkuInformado ? '' : ' Os anúncios sem SKU não aparecem nesta lista porque o analytics ainda está numa versão antiga (precisa da v111).'}</div>
          ${r.fora.length ? `<div style="overflow-x:auto"><table class="tabela"><thead><tr><th>Anúncio</th><th>Título</th><th>SKU</th><th>Por que não entrou</th></tr></thead><tbody>${r.fora.map((a) => `<tr><td style="white-space:nowrap">${esc(a.itemId)}</td><td>${esc(a.titulo)}</td><td>${esc(a.skus.join(', ') || 'sem SKU')}</td><td>${esc(a.motivo)}</td></tr>`).join('')}</tbody></table></div>
          <p class="muted" style="font-size:.88rem;margin:10px 0 0">Para resolver: se o código não existe no Tiny, acerte o SKU no anúncio ou ligue o anúncio ao produto em Tiny &gt; Anúncios. Se o anúncio está sem SKU, faça o mesmo. Depois sincronize de novo.</p>` : '<p style="margin:0">Todos os anúncios lidos viraram produto no site.</p>'}`;
      } catch (e) { saida.innerHTML = `<div class="msg msg-erro" style="margin:0">${esc(e.message)}</div>`; }
    };
    $('amostra').onclick = async () => {
      const saida = $('amostra-saida');
      saida.hidden = false;
      saida.textContent = 'Lendo um produto do Tiny…';
      try { const r = await api(`/api/painel/tiny/amostra?busca=${encodeURIComponent($('amostra-busca').value.trim())}`); saida.textContent = JSON.stringify(r.bruto, null, 2); } catch (e) { saida.textContent = `Não consegui ler: ${e.message}`; }
    };
    document.querySelectorAll('[data-sync]').forEach((b) => (b.onclick = async () => {
      try { await api(`/api/painel/sync/${b.dataset.sync}`, { method: 'POST' }); aviso('ok', 'Sincronização iniciada.'); setTimeout(geral, 1500); } catch (e) { aviso('erro', esc(e.message)); }
    }));
    clearTimeout(relogio);
    const aberto = (id) => $(id) && !$(id).hidden;
    const tique = () => {
      // Com o raio-x ou a amostra abertos, nao redesenha a tela (apagaria o que a pessoa esta lendo).
      if (aberto('raiox-saida') || aberto('anfora-saida') || aberto('amostra-saida') || $('amostra-busca')?.value || document.activeElement === $('amostra-busca')) { relogio = setTimeout(tique, 5000); return; }
      if (!document.querySelector('[data-painel="geral"]').hidden) geral();
    };
    if (sy.rodando) relogio = setTimeout(tique, 5000);
  }

  // ---------- Produtos ----------
  let itens = [];
  let atrasoBusca = null;
  async function produtos() {
    const q = encodeURIComponent($('p-busca').value);
    const r = await api(`/api/painel/produtos?q=${q}&filtro=${$('p-filtro').value}`).catch((e) => (aviso('erro', esc(e.message)), null));
    if (!r) return;
    itens = r.itens;
    const linhas = [...new Set(itens.map((i) => i.conteudo.linha).filter(Boolean))];
    $('linhas-sugestao').innerHTML = linhas.map((l) => `<option>${esc(l)}</option>`).join('');
    $('p-total').textContent = `${r.total} produto(s)${r.total > itens.length ? `, mostrando ${itens.length}` : ''}`;
    $('p-lista').innerHTML = itens.map((p, i) => `<tr>
      <td>${p.foto ? `<img src="${esc(p.foto)}" alt="">` : '<span class="tag tag-esp">sem foto</span>'}</td>
      <td>${esc(p.codigo)}</td>
      <td>${esc(p.conteudo.nome || p.descricao)}<br><span class="muted" style="font-size:.82rem">${esc(p.conteudo.linha || p.categoria || '')}${p.conteudo.aplicacoes?.length ? '' : ' · <span style="color:var(--alerta)">sem aplicação</span>'}</span></td>
      <td>${p.estoque ?? '–'}</td>
      <td><label><input type="checkbox" data-vis="${i}" ${p.visivel ? 'checked' : ''} ${p.situacao !== 'A' ? 'disabled title="Inativo no Tiny"' : ''}> ${p.situacao !== 'A' ? '<span class="tag">inativo</span>' : ''}</label></td>
      <td><button class="btn btn-escuro btn-pequeno" data-editar="${i}">Editar</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">Nenhum produto.</td></tr>';
  }
  $('p-busca').addEventListener('input', () => { clearTimeout(atrasoBusca); atrasoBusca = setTimeout(produtos, 300); });
  $('p-filtro').addEventListener('change', produtos);
  $('p-lista').addEventListener('change', async (e) => {
    const i = e.target.dataset.vis;
    if (i == null) return;
    try { await api(`/api/painel/produtos/${encodeURIComponent(itens[i].codigo)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visivel: e.target.checked }) }); }
    catch (err) { aviso('erro', esc(err.message)); e.target.checked = !e.target.checked; }
  });
  $('p-lista').addEventListener('click', (e) => {
    const i = e.target.closest('[data-editar]')?.dataset.editar;
    if (i != null) editar(itens[i]);
  });

  // ---------- Edição ----------
  let editando = null;
  const lista = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
  function linhaFicha(r = '', v = '') {
    const d = document.createElement('div');
    d.className = 'linha-ficha';
    d.innerHTML = `<input placeholder="Ex.: Grau de proteção" value="${esc(r)}"><input placeholder="Ex.: IP67" value="${esc(v)}"><button type="button" class="btn btn-linha btn-pequeno" style="color:var(--tinta)" aria-label="Remover linha">✕</button>`;
    d.querySelector('button').onclick = () => d.remove();
    $('e-ficha').appendChild(d);
  }
  $('e-mais').onclick = () => linhaFicha();
  function editar(p) {
    editando = p;
    const c = p.conteudo;
    $('e-titulo').textContent = `${p.codigo}`;
    $('e-tiny').textContent = `No Tiny: ${p.descricao}${p.categoria ? ` (${p.categoria})` : ''}`;
    $('e-visivel').checked = p.visivel;
    $('e-destaque').checked = !!c.destaque;
    $('e-lancamento').checked = !!c.lancamento;
    $('e-nome').value = c.nome || '';
    $('e-linha').value = c.linha || '';
    $('e-multiplo').value = c.multiploVenda || '';
    $('e-tensao').value = c.tensao || '';
    $('e-tecnologia').value = c.tecnologia || '';
    $('e-cor').value = c.cor || '';
    $('e-lado').value = c.lado || '';
    $('e-aplicacoes').value = (c.aplicacoes || []).join(', ');
    $('e-refs').value = (c.codigosOriginais || []).join(', ');
    $('e-relacionados').value = (c.relacionados || []).join(', ');
    $('e-resumo').value = c.resumo || '';
    $('e-ficha').innerHTML = '';
    (c.ficha || []).forEach((f) => linhaFicha(f.rotulo, f.valor));
    $('e-msg').textContent = '';
    mostrarFotos(c.imagens || [], p.foto);
    $('editar').showModal();
  }
  // v36: fotos enviadas pelo painel.
  const urlFoto = (n) => (n.startsWith('/') ? n : `/media/${n}`);
  function mostrarFotos(nomes, fotoAtual) {
    $('e-fotos').innerHTML = nomes.length
      ? nomes.map((n) => `<figure><img src="${esc(urlFoto(n))}" alt=""><button type="button" class="btn btn-linha btn-pequeno" data-tirar-foto="${esc(n)}">Tirar</button></figure>`).join('')
      : `<p class="muted" style="margin:0;font-size:.88rem">${fotoAtual ? 'Nenhuma foto enviada pelo painel; o site usa a do anúncio ou do Tiny.' : 'Este produto está sem foto no site.'}</p>`;
  }
  $('e-fotos').addEventListener('click', async (e) => {
    const nome = e.target.closest('[data-tirar-foto]')?.dataset.tirarFoto;
    if (!nome) return;
    try {
      const r = await api(`/api/painel/produtos/${encodeURIComponent(editando.codigo)}/fotos/${encodeURIComponent(nome)}`, { method: 'DELETE' });
      editando.conteudo = r.conteudo;
      mostrarFotos(r.conteudo.imagens || [], null);
      produtos();
    } catch (err) {
      $('e-msg').textContent = err.message;
    }
  });
  $('e-foto').addEventListener('change', async (e) => {
    const arquivos = [...e.target.files];
    e.target.value = '';
    for (const f of arquivos) {
      $('e-msg').textContent = `Enviando ${f.name}…`;
      try {
        const arquivo = await new Promise((ok, falha) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = falha; l.readAsDataURL(f); });
        const r = await api(`/api/painel/produtos/${encodeURIComponent(editando.codigo)}/fotos`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ arquivo }) });
        editando.conteudo = r.conteudo;
        mostrarFotos(r.conteudo.imagens || [], null);
        $('e-msg').textContent = 'Foto enviada.';
      } catch (err) {
        $('e-msg').textContent = err.message;
        return;
      }
    }
    produtos();
  });
  $('e-salvar').onclick = async () => {
    const corpo = {
      visivel: $('e-visivel').checked,
      destaque: $('e-destaque').checked,
      lancamento: $('e-lancamento').checked,
      nome: $('e-nome').value,
      linha: $('e-linha').value,
      multiploVenda: Number($('e-multiplo').value) || 1,
      tensao: $('e-tensao').value,
      tecnologia: $('e-tecnologia').value,
      cor: $('e-cor').value,
      lado: $('e-lado').value,
      aplicacoes: lista($('e-aplicacoes').value),
      codigosOriginais: lista($('e-refs').value),
      relacionados: lista($('e-relacionados').value),
      resumo: $('e-resumo').value,
      ficha: [...$('e-ficha').children].map((d) => { const [r, v] = d.querySelectorAll('input'); return { rotulo: r.value, valor: v.value }; }),
    };
    $('e-salvar').disabled = true;
    try {
      await api(`/api/painel/produtos/${encodeURIComponent(editando.codigo)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
      $('editar').close();
      aviso('ok', `${esc(editando.codigo)} salvo.`);
      produtos();
    } catch (e) {
      $('e-msg').textContent = e.message;
    } finally {
      $('e-salvar').disabled = false;
    }
  };

  // ---------- Planilha ----------
  $('baixar').addEventListener('click', async (e) => {
    e.preventDefault();
    try {
      const csv = await api('/api/painel/conteudo/exportar');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = 'conteudo-portal.csv';
      a.click();
    } catch (err) { aviso('erro', esc(err.message)); }
  });
  $('csv-arquivo').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (f) $('csv').value = await f.text();
  });
  $('importar').addEventListener('click', async () => {
    try {
      const r = await api('/api/painel/conteudo/importar', { method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: $('csv').value });
      $('import-msg').innerHTML = `<div class="msg msg-ok">${r.aplicados} produto(s) atualizados.</div>${r.erros.length ? `<div class="msg msg-erro">${r.erros.map(esc).join('<br>')}</div>` : ''}`;
    } catch (err) { $('import-msg').innerHTML = `<div class="msg msg-erro">${esc(err.message)}</div>`; }
  });

  // ---------- Cadastros ----------
  async function cadastros() {
    const r = await api('/api/painel/cadastros').catch((e) => (aviso('erro', esc(e.message)), null));
    if (!r) return;
    const tag = { pendente: 'tag-esp', aprovado: 'tag-ok', recusado: 'tag-nao' };
    $('n-pend').textContent = (() => { const n = r.itens.filter((c) => c.situacao === 'pendente').length; return n ? String(n) : ''; })();
    $('c-lista').innerHTML = r.itens.map((c) => `<tr>
      <td>${quando(c.criadoEm)}</td>
      <td><strong>${esc(c.razaoSocial)}</strong><br>${c.tipoPessoa === 'PF' ? 'CPF' : 'CNPJ'} ${esc(c.cnpj)}<br><span class="muted" style="font-size:.85rem">${esc([c.cidade, c.uf].filter(Boolean).join('/'))}${c.situacaoReceita ? `, Receita: ${esc(c.situacaoReceita)}` : ''}${c.cnae ? `<br>${esc(c.cnae)}` : ''}</span></td>
      <td>${esc(c.contatoNome)}<br><a href="mailto:${esc(c.email)}">${esc(c.email)}</a><br>${esc(c.telefone)}${c.mensagem ? `<br><em class="muted">${esc(c.mensagem)}</em>` : ''}</td>
      <td>${esc(c.tipoCliente)}</td>
      <td><span class="tag ${tag[c.situacao]}">${c.situacao}</span></td>
      <td style="white-space:nowrap">${c.situacao !== 'aprovado' ? `<button class="btn btn-faixa btn-pequeno" data-c="${c.id}" data-s="aprovado">Aprovar</button>` : ''}
          ${c.situacao !== 'recusado' ? `<button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-c="${c.id}" data-s="recusado">Recusar</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Nenhum cadastro ainda.</td></tr>';
  }
  // ---------- Usuários (v30) ----------
  // ---------- v50: peso e medidas do ML no Tiny ----------
  const NOME_CAMPO = { pesoBruto: 'Peso bruto', pesoLiquido: 'Peso líquido', altura: 'Altura', largura: 'Largura', comprimento: 'Comprimento' };
  const fmtCampo = (campo, v) => (v == null ? '<span class="tag tag-nao">vazio</span>' : campo === 'pesoBruto' || campo === 'pesoLiquido' ? `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} kg` : `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} cm`);
  let pesoItens = [];
  let ultimoResumo = [];
  function mostrarResumo() {
    if (!ultimoResumo.length) return;
    const linhas = ultimoResumo.map((x) => {
      const mud = (x.campos || []).map((c) => `${NOME_CAMPO[c.campo]}: ${fmtCampo(c.campo, c.tiny)} → ${fmtCampo(c.campo, c.ml)}`).join('<br>') || '<span class="muted">já estava igual no Tiny</span>';
      const sit = x.ok ? '<span class="tag tag-sim">conferido no Tiny</span>' : `<span class="tag tag-nao">problema</span><br><span style="font-size:.85rem">${esc(x.erro || '')}</span>`;
      return `<tr><td>${esc(x.codigo)}</td><td>${mud}</td><td>${sit}</td></tr>`;
    }).join('');
    $('pt-msg').insertAdjacentHTML('afterbegin', `<div class="form-caixa" style="margin:0 0 12px"><h3 style="margin:0 0 8px">O que foi feito agora</h3><div style="overflow-x:auto"><table class="tabela"><thead><tr><th>Código</th><th>Antes → depois</th><th>Resultado</th></tr></thead><tbody>${linhas}</tbody></table></div></div>`);
  }
  async function pesoTinyAba() {
    const r = await api('/api/painel/peso-tiny').catch((e) => (aviso('erro', esc(e.message)), null));
    if (!r) return;
    pesoItens = r.itens;
    desenharPeso();
    $('pt-msg').innerHTML = [
      r.sincronizando ? '<div class="msg msg-info">A sincronização está rodando. Dá para olhar, mas só dá para gravar quando ela terminar.</div>' : '',
      r.variacoes ? `<div class="msg msg-info">${r.variacoes} variação(ões) (cor, medida) também têm diferença, mas ficam de fora por enquanto: ajuste no produto pai, direto no Tiny.</div>` : '',
    ].join('');
    $('pt-hist').innerHTML = r.historico.length
      ? `<table class="tabela"><thead><tr><th>Quando</th><th>Quem</th><th>Código</th><th>O que mudou</th></tr></thead><tbody>${r.historico.map((h) => `<tr><td>${quando(h.em)}</td><td>${esc(h.quem)}</td><td>${esc(h.codigo)}</td><td>${h.campos.map((c) => `${NOME_CAMPO[c.campo]}: ${fmtCampo(c.campo, c.tiny)} → ${fmtCampo(c.campo, c.ml)}`).join('<br>')}${h.alterados ? `<br><span class="tag tag-nao">o Tiny mudou também: ${esc(h.alterados.join(', '))}</span>` : ''}${h.naoAplicados ? `<br><span class="tag tag-nao">o Tiny aceitou mas não mudou: ${esc(h.naoAplicados.map((c) => NOME_CAMPO[c]).join(', '))}</span>` : h.semConferencia ? '<br><span class="muted">não deu para conferir</span>' : h.alterados ? '' : '<br><span class="muted">conferido no Tiny</span>'}</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted" style="margin:0">Nada gravado ainda.</p>';
  }
  function desenharPeso() {
    const soVazios = $('pt-so-vazios').checked;
    const lista = soVazios ? pesoItens.filter((i) => i.campos.every((c) => c.acao === 'preencher')) : pesoItens;
    const preencher = pesoItens.filter((i) => i.campos.some((c) => c.acao === 'preencher')).length;
    const corrigir = pesoItens.filter((i) => i.campos.some((c) => c.acao === 'corrigir')).length;
    $('pt-total').textContent = `${pesoItens.length} produto(s): ${preencher} com campo vazio no Tiny, ${corrigir} com valor diferente`;
    $('n-peso').textContent = pesoItens.length ? String(pesoItens.length) : '';
    $('pt-todos').checked = false;
    $('pt-lista').innerHTML = lista.length
      ? lista.map((i) => `<tr><td><input type="checkbox" data-pt="${esc(i.id)}" aria-label="Marcar ${esc(i.codigo)}"></td><td>${esc(i.codigo)}</td><td>${esc(i.nome)}<br><a class="muted" href="https://produto.mercadolivre.com.br/${esc(i.itemId.replace(/^MLB/, 'MLB-'))}" target="_blank" rel="noopener">${esc(i.itemId)}</a> · <button type="button" class="btn-link" data-ptx="${esc(i.id)}" style="background:none;border:0;padding:0;color:var(--tinta);text-decoration:underline;cursor:pointer;font:inherit">Raio-x</button><pre data-ptx-out="${esc(i.id)}" hidden style="white-space:pre-wrap;font-size:.75rem;max-width:520px;margin:6px 0 0"></pre></td>
          <td>${i.campos.map((c) => `${NOME_CAMPO[c.campo]}: ${fmtCampo(c.campo, c.tiny)}`).join('<br>')}</td>
          <td>${i.campos.map((c) => `${NOME_CAMPO[c.campo]}: <strong>${fmtCampo(c.campo, c.ml)}</strong>${c.acao === 'corrigir' ? ' <span class="muted">(corrige)</span>' : ' <span class="muted">(preenche)</span>'}`).join('<br>')}</td></tr>`).join('')
      : '<tr><td colspan="5" class="muted">Nenhuma diferença: o Tiny já tem o mesmo peso e as mesmas medidas dos anúncios (ou os anúncios ainda não informam). Se acabou de implantar, rode uma sincronização.</td></tr>';
  }
  $('pt-so-vazios')?.addEventListener('change', desenharPeso);
  $('pt-lista')?.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ptx]');
    if (!b) return;
    const out = document.querySelector(`[data-ptx-out="${CSS.escape(b.dataset.ptx)}"]`);
    out.hidden = false;
    out.textContent = 'Lendo no Tiny...';
    try { out.textContent = JSON.stringify(await api(`/api/painel/peso-tiny/raio-x/${encodeURIComponent(b.dataset.ptx)}`), null, 2); } catch (err) { out.textContent = err.message; }
  });
  $('pt-todos')?.addEventListener('change', (e) => document.querySelectorAll('[data-pt]').forEach((c) => (c.checked = e.target.checked)));
  $('pt-gravar')?.addEventListener('click', async () => {
    const ids = [...document.querySelectorAll('[data-pt]:checked')].map((c) => c.dataset.pt);
    if (!ids.length) return aviso('erro', 'Marque pelo menos um produto.');
    const botao = $('pt-gravar');
    botao.disabled = true;
    const ok = [];
    const erros = [];
    let parou = false;
    try {
      for (let i = 0; i < ids.length && !parou; i += 10) {
        botao.textContent = `Gravando ${Math.min(i + 10, ids.length)} de ${ids.length}...`;
        const r = await api('/api/painel/peso-tiny/gravar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: ids.slice(i, i + 10) }) });
        for (const x of r.resultados) (x.ok ? ok : erros).push(x);
        if (r.resultados.some((x) => x.alterados?.length)) parou = true;
      }
      aviso(erros.length ? 'erro' : 'ok', `${ok.length} produto(s) gravado(s) e conferido(s) no Tiny${erros.length ? `, ${erros.length} com problema` : ''}. O resumo está logo abaixo.`);
      ultimoResumo = [...ok, ...erros];
    } catch (e) {
      aviso('erro', `${ok.length ? `${ok.length} gravado(s) antes do erro. ` : ''}${esc(e.message)}`);
    } finally {
      botao.disabled = false;
      botao.textContent = 'Gravar no Tiny';
      await pesoTinyAba();
      mostrarResumo();
    }
  });

  async function usuariosAba() {
    const r = await api('/api/painel/usuarios').catch((e) => (aviso('erro', esc(e.message)), null));
    if (!r) return;
    $('u-lista').innerHTML = r.itens.map((u) => `<tr>
      <td><strong>${esc(u.nome)}</strong></td>
      <td>${esc(u.usuario)}</td>
      <td><select data-u="${u.id}" data-campo="papel" style="padding:.4em;border:1px solid var(--borda);border-radius:6px"><option value="equipe" ${u.papel === 'equipe' ? 'selected' : ''}>Equipe</option><option value="admin" ${u.papel === 'admin' ? 'selected' : ''}>Administrador</option></select></td>
      <td><span class="tag ${u.ativo ? 'tag-ok' : 'tag-nao'}">${u.ativo ? 'ativo' : 'desligado'}</span></td>
      <td>${quando(u.ultimoAcesso)}</td>
      <td style="white-space:nowrap"><button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-u="${u.id}" data-acao="senha">Trocar senha</button>
        <button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-u="${u.id}" data-acao="${u.ativo ? 'desligar' : 'ligar'}">${u.ativo ? 'Desligar acesso' : 'Ligar acesso'}</button>
        <button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-u="${u.id}" data-acao="apagar" data-nome="${esc(u.nome)}">Apagar</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">Nenhum usuário ainda. Por enquanto só a senha principal entra no painel.</td></tr>';
  }
  $('u-novo').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/painel/usuarios', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nome: $('u-nome').value, usuario: $('u-usuario').value, senha: $('u-senha').value, papel: $('u-papel').value }) });
      $('u-msg').innerHTML = `<div class="msg msg-ok">Usuário criado. Passe o usuário e a senha para a pessoa.</div>`;
      e.target.reset();
      usuariosAba();
    } catch (err) { $('u-msg').innerHTML = `<div class="msg msg-erro">${esc(err.message)}</div>`; }
  });
  const mudarUsuario = async (id, corpo, metodo = 'PUT') => {
    try { await api(`/api/painel/usuarios/${encodeURIComponent(id)}`, { method: metodo, headers: corpo ? { 'content-type': 'application/json' } : {}, body: corpo ? JSON.stringify(corpo) : undefined }); aviso('ok', 'Feito.'); } catch (err) { aviso('erro', esc(err.message)); }
    usuariosAba();
  };
  $('u-lista').addEventListener('change', (e) => {
    const el = e.target.closest('[data-campo="papel"]');
    if (el) mudarUsuario(el.dataset.u, { papel: el.value });
  });
  let apagarArmado = null;
  $('u-lista').addEventListener('click', (e) => {
    const b = e.target.closest('[data-acao]');
    if (!b) return;
    const id = b.dataset.u;
    if (b.dataset.acao === 'desligar') mudarUsuario(id, { ativo: false });
    if (b.dataset.acao === 'ligar') mudarUsuario(id, { ativo: true });
    if (b.dataset.acao === 'apagar') {
      // Dois cliques em vez de janela de confirmacao.
      if (apagarArmado !== id) { apagarArmado = id; b.textContent = 'Clique de novo para apagar'; return; }
      apagarArmado = null;
      mudarUsuario(id, null, 'DELETE');
    }
    if (b.dataset.acao === 'senha') {
      const td = b.closest('td');
      td.innerHTML = `<form style="display:flex;gap:6px;flex-wrap:wrap"><input type="password" minlength="8" required placeholder="Nova senha (mín. 8)" autocomplete="new-password" style="padding:.45em .6em;border:1px solid var(--borda);border-radius:6px"><button class="btn btn-faixa btn-pequeno">Salvar</button><button type="button" class="btn btn-linha btn-pequeno" style="color:var(--tinta)">Cancelar</button></form>`;
      td.querySelector('form').onsubmit = (ev) => { ev.preventDefault(); mudarUsuario(id, { senha: td.querySelector('input').value }); };
      td.querySelector('button[type=button]').onclick = usuariosAba;
    }
  });

  $('c-lista').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    try {
      await api(`/api/painel/cadastros/${b.dataset.c}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ situacao: b.dataset.s }) });
      cadastros();
    } catch (err) { aviso('erro', esc(err.message)); }
  });

  // ---------- Pedidos do site ----------
  const reais = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  async function pedidos() {
    const r = await api('/api/painel/pedidos').catch((e) => (aviso('erro', esc(e.message)), null));
    if (!r) return;
    const sit = { aguardando_pagamento: ['aguardando', 'tag-esp'], pago: ['pago', 'tag-ok'], cancelado: ['cancelado', 'tag-nao'], estornado: ['devolvido', 'tag-nao'] };
    $('ped-lista').innerHTML = r.itens.map((p) => {
      const [rot, cor] = sit[p.situacao] || [p.situacao, 'tag-esp'];
      const tiny = p.tiny.pedidoId
        ? `<span class="tag tag-ok">pedido ${esc(p.tiny.numero || p.tiny.pedidoId)}</span>`
        : p.tiny.erro ? `<span class="tag tag-nao">não entrou</span><br><span style="font-size:.82rem;color:#8e1b14">${esc(p.tiny.erro)}</span>`
        : p.situacao === 'pago' ? '<span class="tag tag-esp">não enviado</span>' : '';
      return `<tr>
        <td><a href="${esc(p.link)}" target="_blank"><strong>${esc(p.numero)}</strong></a><br><span class="muted" style="font-size:.85rem">${quando(p.criadoEm)}</span></td>
        <td><strong>${esc(p.cliente.nome)}</strong><br>${esc(p.cliente.documento)}<br>${esc(p.cliente.telefone)}<br><a href="mailto:${esc(p.cliente.email)}">${esc(p.cliente.email)}</a><br><span class="muted" style="font-size:.85rem">${esc(`${p.endereco.rua}, ${p.endereco.numero}${p.endereco.complemento ? ` ${p.endereco.complemento}` : ''}, ${p.endereco.bairro}, ${p.endereco.cidade}/${p.endereco.uf}, ${p.endereco.cep}`)}</span></td>
        <td>${p.itens.some((i) => i.atacado) ? '<span class="tag tag-ok">atacado</span><br>' : ''}${p.itens.map((i) => `${i.quantidade} x ${esc(i.codigo)}<br><span class="muted" style="font-size:.85rem">${esc(i.nome)}</span>`).join('<br>')}${p.observacao ? `<br><em class="muted">${esc(p.observacao)}</em>` : ''}</td>
        <td style="white-space:nowrap"><strong>${reais(p.total)}</strong><br><span class="muted" style="font-size:.85rem">${p.desconto ? `cupom ${esc(p.cupom || '')}: − ${reais(p.desconto)}<br>` : ''}${p.descontoPix ? `Pix: − ${reais(p.descontoPix)}<br>` : ''}frete ${reais(p.frete.preco)}<br>${esc(`${p.frete.empresa} ${p.frete.nome}`.trim())}</span></td>
        <td><span class="tag ${cor}">${rot}</span>${p.mp.status && p.situacao !== 'pago' ? `<br><span class="muted" style="font-size:.82rem">MP: ${esc(p.mp.status)}</span>` : ''}${p.mp.pagamentoId ? `<br><span class="muted" style="font-size:.82rem">nº ${esc(p.mp.pagamentoId)}</span>` : ''}</td>
        <td>${tiny}</td>
        <td style="white-space:nowrap">
          ${p.situacao === 'pago' && !p.tiny.pedidoId ? `<button class="btn btn-faixa btn-pequeno" data-p="${esc(p.numero)}" data-a="tiny">Enviar ao Tiny</button>` : ''}
          ${p.situacao === 'aguardando_pagamento' ? `<button class="btn btn-escuro btn-pequeno" data-p="${esc(p.numero)}" data-a="conferir">Conferir pagamento</button> <button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-p="${esc(p.numero)}" data-a="cancelar">Cancelar</button>` : ''}
        </td></tr>`;
    }).join('') || '<tr><td colspan="7" class="muted">Nenhum pedido ainda.</td></tr>';
  }
  $('ped-lista').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-p]');
    if (!b) return;
    b.disabled = true;
    aviso('', '');
    try {
      await api(`/api/painel/pedidos/${b.dataset.p}/${b.dataset.a}`, { method: 'POST' });
    } catch (err) { aviso('erro', esc(err.message)); }
    pedidos();
  });

  // ---------- Preços e descontos ----------
  let pre = null;
  const numero = (v) => (v === '' || v == null ? '' : String(v).replace('.', ','));
  const lerNumero = (v) => Number(String(v || '').replace(',', '.')) || 0;
  function pintarPrecos() {
    const r = pre.regras;
    const linhaPromo = (p, i) => `<div class="pre-linha" data-promo="${i}">
      <input type="text" class="largo" data-k="nome" placeholder="Nome (ex.: Natal)" maxlength="40" value="${esc(p.nome || '')}" aria-label="Nome da promoção">
      <input type="number" data-k="pct" min="1" max="90" step="0.5" placeholder="%" value="${p.pct || ''}" aria-label="Desconto em %"> %
      de <input type="date" data-k="inicio" value="${esc(p.inicio || '')}" aria-label="Começa em"> até <input type="date" data-k="fim" value="${esc(p.fim || '')}" aria-label="Termina em">
      <select data-k="dep" aria-label="Onde vale"><option value="">Todos os departamentos</option>${pre.departamentos.map((d) => `<option value="${esc(d.slug)}" ${p.departamentos && p.departamentos[0] === d.slug ? 'selected' : ''}>Só ${esc(d.nome)}</option>`).join('')}${p.departamentos && p.departamentos[0] && !pre.departamentos.some((d) => d.slug === p.departamentos[0]) ? `<option value="${esc(p.departamentos[0])}" selected>Só ${esc(p.departamentos[0])} (sem produtos agora)</option>` : ''}</select>
      <label class="esc-check"><input type="checkbox" data-k="ativa" ${p.ativa === false ? '' : 'checked'}> ligada</label>
      <span class="tag ${p.ativa === false ? 'tag-nao' : p.inicio && p.fim && pre.hoje >= p.inicio && pre.hoje <= p.fim ? 'tag-ok' : 'tag-esp'}">${p.ativa === false ? 'desligada' : !p.inicio || !p.fim ? 'incompleta' : pre.hoje < p.inicio ? 'agendada' : pre.hoje > p.fim ? 'encerrada' : 'valendo'}</span>
      <button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-tirar-promo="${i}">Apagar</button></div>`;
    const linhaCupom = (c, i) => `<div class="pre-linha" data-cupom="${i}">
      <input type="text" data-k="codigo" placeholder="CÓDIGO" maxlength="24" style="width:150px;text-transform:uppercase" value="${esc(c.codigo || '')}" aria-label="Código do cupom">
      <input type="number" data-k="valor" min="0" step="0.5" value="${c.valor || ''}" aria-label="Valor do desconto">
      <select data-k="tipo" aria-label="Tipo"><option value="pct" ${c.tipo === 'valor' ? '' : 'selected'}>% de desconto</option><option value="valor" ${c.tipo === 'valor' ? 'selected' : ''}>reais de desconto</option></select>
      compra mínima R$ <input type="number" data-k="minimo" min="0" step="1" value="${c.minimo || ''}" aria-label="Compra mínima">
      vale até <input type="date" data-k="fim" value="${esc(c.fim || '')}" aria-label="Vale até">
      limite <input type="number" data-k="limite" min="0" step="1" placeholder="sem" value="${c.limite || ''}" aria-label="Limite de usos"> usos
      <label class="esc-check"><input type="checkbox" data-k="ativo" ${c.ativo === false ? '' : 'checked'}> ligado</label>
      <span class="muted" style="font-size:.88rem">${c.usos || 0} uso(s)</span>
      <button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-tirar-cupom="${i}">Apagar</button></div>`;
    $('pre').innerHTML = `
      <div class="form-caixa">
        <h3>De onde vem o preço</h3>
        <p class="muted">Vale para os ${pre.produtos} produtos do site. Os descontos abaixo são aplicados em cima deste preço.</p>
        <label class="pre-radio"><input type="radio" name="pre-base" value="tiny" ${r.base === 'tiny' ? 'checked' : ''}><span><strong>Preço de venda do cadastro do Tiny</strong><br><span class="muted">Você muda o preço no Tiny e o site acompanha na próxima sincronização. ${pre.semPrecoTiny ? `${pre.semPrecoTiny} produto(s) do site estão sem preço de venda no Tiny e usariam o do Mercado Livre.` : 'Todos os produtos do site têm preço no Tiny.'}</span></span></label>
        <label class="pre-radio"><input type="radio" name="pre-base" value="ml" ${r.base === 'tiny' ? '' : 'checked'}><span><strong>Preço do anúncio do Mercado Livre, com <input type="number" id="pre-ml" min="0" max="90" step="0.5" value="${r.descontoMl}" aria-label="Desconto sobre o Mercado Livre"> % a menos</strong><br><span class="muted">${pre.semPrecoMl} produto(s) do site não têm anúncio casado e usam o preço do Tiny.</span></span></label>
      </div>
      <div class="form-caixa">
        <h3>Desconto por departamento</h3>
        <p class="muted">Desconto fixo, sem data para acabar. Deixe em branco onde não quer desconto.</p>
        ${pre.departamentos.map((d) => `<div class="pre-linha"><span>${esc(d.nome)} <span class="muted">(${d.produtos} produto${d.produtos === 1 ? '' : 's'})</span></span><input type="number" min="0" max="90" step="0.5" data-dep="${esc(d.slug)}" value="${r.departamentos[d.slug] || ''}" aria-label="Desconto em ${esc(d.nome)}"> %</div>`).join('') || '<p class="muted">Ainda não há departamentos com produtos no site.</p>'}
      </div>
      <div class="form-caixa">
        <h3>Atacado para CNPJ</h3>
        <p class="muted">Desconto de atacado de cada departamento, calculado sobre o preço cheio do site. Vale para CNPJ ativo na Receita, liberado na hora, quando a pessoa leva a quantidade mínima <strong>do mesmo produto</strong>. Não soma com promoção nem com o desconto por departamento: vale o menor preço. Em branco, o departamento não tem atacado. Para barrar um CNPJ, recuse o cadastro dele na aba Cadastros.</p>
        <div class="pre-linha"><span><strong>Quantidade mínima</strong> por produto</span><input type="number" id="pre-atac-min" min="1" max="10000" step="1" value="${r.atacado.minimo}" aria-label="Quantidade mínima do mesmo produto para o atacado"> un.</div>
        ${pre.departamentos.map((d) => `<div class="pre-linha"><span>${esc(d.nome)} <span class="muted">(${d.produtos} produto${d.produtos === 1 ? '' : 's'})</span></span><input type="number" min="0" max="90" step="0.5" data-atac="${esc(d.slug)}" value="${r.atacado.departamentos[d.slug] || ''}" aria-label="Atacado em ${esc(d.nome)}"> %</div>`).join('')}
      </div>
      <div class="form-caixa">
        <h3>Desconto por forma de pagamento</h3>
        <p class="muted">Aparece no produto, no catálogo e no fechamento da compra. Vale sobre os produtos, não sobre o frete. Soma com promoção e atacado, mas não com cupom. Zero desliga.</p>
        <div class="pre-linha"><span><strong>Pix</strong></span><input type="number" id="pre-pix" min="0" max="50" step="0.5" value="${r.pagamento.pix}" aria-label="Desconto no Pix"> %</div>
      </div>
      <div class="form-caixa">
        <h3>Promoções com data</h3>
        <p class="muted">Para Natal, Black Friday, queima de estoque. Começa e termina sozinha nas datas. Se o produto já tem desconto de departamento, vale o maior dos dois (não somam). O nome aparece como selo no produto.</p>
        ${r.promocoes.map(linhaPromo).join('')}
        <div style="margin-top:12px"><button class="btn btn-escuro btn-pequeno" id="pre-nova-promo">Nova promoção</button></div>
      </div>
      <div class="form-caixa">
        <h3>Cupons</h3>
        <p class="muted">O cliente digita o código no carrinho. O desconto vale sobre os produtos (não sobre o frete) e soma com promoção, desconto de departamento e atacado, mas não com o do Pix. Um cupom por pedido. O uso é contado quando o pedido é pago.</p>
        ${r.cupons.map(linhaCupom).join('')}
        <div style="margin-top:12px"><button class="btn btn-escuro btn-pequeno" id="pre-novo-cupom">Novo cupom</button></div>
      </div>`;
  }
  // Lê o que está na tela de volta para o objeto (antes de redesenhar ou salvar).
  function colherPrecos() {
    if (!pre) return;
    const r = pre.regras;
    const base = document.querySelector('input[name="pre-base"]:checked');
    if (base) r.base = base.value;
    if ($('pre-ml')) r.descontoMl = lerNumero($('pre-ml').value);
    document.querySelectorAll('[data-dep]').forEach((i) => { const v = lerNumero(i.value); if (v > 0) r.departamentos[i.dataset.dep] = v; else delete r.departamentos[i.dataset.dep]; });
    if ($('pre-pix')) r.pagamento.pix = lerNumero($('pre-pix').value);
    if ($('pre-atac-min')) r.atacado.minimo = Math.max(1, Math.floor(lerNumero($('pre-atac-min').value)) || 5);
    document.querySelectorAll('[data-atac]').forEach((i) => { const v = lerNumero(i.value); if (v > 0) r.atacado.departamentos[i.dataset.atac] = v; else delete r.atacado.departamentos[i.dataset.atac]; });
    const campo = (linha, k) => linha.querySelector(`[data-k="${k}"]`);
    document.querySelectorAll('[data-promo]').forEach((l) => {
      const p = r.promocoes[Number(l.dataset.promo)];
      if (!p) return;
      Object.assign(p, { nome: campo(l, 'nome').value.trim(), pct: lerNumero(campo(l, 'pct').value), inicio: campo(l, 'inicio').value, fim: campo(l, 'fim').value, departamentos: campo(l, 'dep').value ? [campo(l, 'dep').value] : [], ativa: campo(l, 'ativa').checked });
    });
    document.querySelectorAll('[data-cupom]').forEach((l) => {
      const c = r.cupons[Number(l.dataset.cupom)];
      if (!c) return;
      Object.assign(c, { codigo: campo(l, 'codigo').value.trim().toUpperCase(), valor: lerNumero(campo(l, 'valor').value), tipo: campo(l, 'tipo').value, minimo: lerNumero(campo(l, 'minimo').value), fim: campo(l, 'fim').value || null, limite: lerNumero(campo(l, 'limite').value) || null, ativo: campo(l, 'ativo').checked });
    });
  }
  async function precosAba() {
    const r = await api('/api/painel/precos').catch((e) => (aviso('erro', esc(e.message)), null));
    if (!r) return;
    pre = r;
    $('pre-msg').textContent = '';
    pintarPrecos();
  }
  $('pre').addEventListener('click', (e) => {
    const alvo = e.target.closest('#pre-nova-promo, #pre-novo-cupom, [data-tirar-promo], [data-tirar-cupom]');
    if (!alvo) return;
    colherPrecos();
    if (alvo.id === 'pre-nova-promo') pre.regras.promocoes.push({ nome: '', pct: 0, inicio: pre.hoje, fim: '', departamentos: [], ativa: true });
    else if (alvo.id === 'pre-novo-cupom') pre.regras.cupons.push({ codigo: '', tipo: 'pct', valor: 0, minimo: 0, fim: null, limite: null, usos: 0, ativo: true });
    else if (alvo.dataset.tirarPromo !== undefined) pre.regras.promocoes.splice(Number(alvo.dataset.tirarPromo), 1);
    else pre.regras.cupons.splice(Number(alvo.dataset.tirarCupom), 1);
    $('pre-msg').textContent = 'Alterações ainda não salvas.';
    pintarPrecos();
  });
  $('pre').addEventListener('input', () => { $('pre-msg').textContent = 'Alterações ainda não salvas.'; });
  $('pre-salvar').addEventListener('click', async () => {
    colherPrecos();
    const r = pre.regras;
    const promoRuim = r.promocoes.find((p) => !p.nome || !(p.pct > 0) || !p.inicio || !p.fim || p.fim < p.inicio);
    if (promoRuim) { $('pre-msg').textContent = 'Há promoção incompleta: preencha nome, desconto e as duas datas (a final depois da inicial), ou apague a linha.'; return; }
    const cupomRuim = r.cupons.find((c) => (c.codigo || '').replace(/[^A-Z0-9_-]/g, '').length < 3 || !(c.valor > 0));
    if (cupomRuim) { $('pre-msg').textContent = 'Há cupom incompleto: o código precisa de 3 letras ou números e o desconto de um valor, ou apague a linha.'; return; }
    try {
      const resp = await api('/api/painel/precos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r) });
      pre.regras = resp.regras;
      pintarPrecos();
      $('pre-msg').textContent = 'Salvo. Os preços do site já mudaram.';
    } catch (err) { $('pre-msg').textContent = err.message; }
  });

  // ---------- Escolher produtos ----------
  const esc$ = { pagina: 1, marcados: new Set(), espera: 0 };
  const tipos = { S: 'simples', K: 'kit', V: 'com variações', F: 'fabricado', M: 'matéria-prima' };
  function pintarMarcados() {
    const n = esc$.marcados.size;
    $('esc-n').textContent = `${n} marcado${n === 1 ? '' : 's'}`;
    document.querySelectorAll('[data-esc]').forEach((b) => (b.disabled = !n));
  }
  async function escolherAba() {
    const p = new URLSearchParams({ q: $('esc-busca').value, filtro: $('esc-filtro').value, pagina: String(esc$.pagina), ocultos: $('esc-ocultos').checked ? '1' : '' });
    const r = await api(`/api/painel/escolher?${p}`).catch((e) => (aviso('erro', esc(e.message)), null));
    if (!r) return;
    esc$.pagina = r.pagina;
    $('esc-texto').innerHTML = r.listaLida
      ? `Marque os produtos do Tiny que devem aparecer no site e diga o departamento. Nada é alterado no Tiny. "Colocar no site" vale depois da próxima sincronização; "Tirar do site" vale na hora. Hoje: <strong>${r.colocados}</strong> colocado(s) por você, <strong>${r.tirados}</strong> tirado(s)${r.escondidosPelasRegras ? `, e ${r.escondidosPelasRegras} kits e duplicados de marketplace escondidos desta lista` : ''}.`
      : 'A lista do Tiny ainda não foi lida nesta versão. Clique em "Sincronizar agora" e volte aqui quando terminar.';
    $('esc-deps').innerHTML = r.departamentos.map((d) => `<option value="${esc(d)}">`).join('');
    $('esc-sync').disabled = r.sincronizando || !r.tiny;
    $('esc-sync').textContent = r.sincronizando ? 'Sincronizando…' : 'Sincronizar agora';
    const tag = { no_site: ['no site', 'tag-ok'], entra_na_proxima: ['entra na próxima sincronização', 'tag-esp'], tirado: ['tirado por você', 'tag-nao'], fora: ['fora', ''] };
    $('esc-lista').innerHTML = r.itens.map((i) => {
      const [rot, cor] = tag[i.estado];
      const on = esc$.marcados.has(i.id);
      return `<tr class="${on ? 'marcado' : ''}">
        <td><input type="checkbox" data-id="${esc(i.id)}" ${on ? 'checked' : ''} aria-label="Marcar ${esc(i.codigo)}"></td>
        <td><strong>${esc(i.codigo || 'sem código')}</strong></td>
        <td>${esc(i.nome)}</td>
        <td class="muted">${esc(tipos[i.tipo] || i.tipo || '')}</td>
        <td>${cor ? `<span class="tag ${cor}">${rot}</span>` : `<span class="muted">${rot}</span>`}${i.escolha === 'colocado' && i.estado === 'no_site' ? '<br><span class="muted" style="font-size:.82rem">colocado por você</span>' : ''}</td>
        <td>${esc(i.departamento)}</td></tr>`;
    }).join('') || `<tr><td colspan="6" class="muted">${r.listaLida ? 'Nenhum produto com esse filtro.' : 'Sem lista do Tiny ainda.'}</td></tr>`;
    $('esc-todos').checked = r.itens.length > 0 && r.itens.every((i) => esc$.marcados.has(i.id));
    $('esc-pag').innerHTML = r.paginas > 1
      ? `<button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-pg="${r.pagina - 1}" ${r.pagina <= 1 ? 'disabled' : ''}>Anterior</button><span class="muted">Página ${r.pagina} de ${r.paginas} · ${r.total} produtos</span><button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-pg="${r.pagina + 1}" ${r.pagina >= r.paginas ? 'disabled' : ''}>Próxima</button>`
      : `<span class="muted">${r.total} produto(s)</span>`;
    pintarMarcados();
  }
  const escRecarregar = () => { esc$.pagina = 1; escolherAba(); };
  $('esc-busca').addEventListener('input', () => { clearTimeout(esc$.espera); esc$.espera = setTimeout(escRecarregar, 300); });
  $('esc-filtro').addEventListener('change', escRecarregar);
  $('esc-ocultos').addEventListener('change', escRecarregar);
  $('esc-pag').addEventListener('click', (e) => { const b = e.target.closest('[data-pg]'); if (b) { esc$.pagina = Number(b.dataset.pg); escolherAba(); } });
  $('esc-lista').addEventListener('change', (e) => {
    const c = e.target.closest('[data-id]');
    if (!c) return;
    if (c.checked) esc$.marcados.add(c.dataset.id); else esc$.marcados.delete(c.dataset.id);
    c.closest('tr').classList.toggle('marcado', c.checked);
    pintarMarcados();
  });
  $('esc-todos').addEventListener('change', (e) => {
    document.querySelectorAll('#esc-lista [data-id]').forEach((c) => {
      c.checked = e.target.checked;
      if (c.checked) esc$.marcados.add(c.dataset.id); else esc$.marcados.delete(c.dataset.id);
      c.closest('tr').classList.toggle('marcado', c.checked);
    });
    pintarMarcados();
  });
  const escAviso = (tipo, html) => { $('esc-aviso').innerHTML = html ? `<div class="msg msg-${tipo}" style="margin:0 0 12px">${html}</div>` : ''; };
  document.querySelector('.esc-acoes').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-esc]');
    if (!b) return;
    const acao = b.dataset.esc;
    const departamento = $('esc-dep').value.trim();
    if (acao === 'colocar' && !departamento) { escAviso('erro', 'Diga o departamento em que esses produtos vão aparecer no site.'); $('esc-dep').focus(); return; }
    try {
      const r = await api('/api/painel/escolher', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [...esc$.marcados], acao, departamento }) });
      esc$.marcados.clear();
      escAviso('ok', acao === 'colocar' ? `${r.mudou} produto(s) marcados para o departamento <strong>${esc(departamento)}</strong>. Clique em "Sincronizar agora" para eles aparecerem no site.`
        : acao === 'tirar' ? `${r.mudou} produto(s) tirados do site.` : `${r.mudou} produto(s) voltaram às regras automáticas. Vale na próxima sincronização.`);
      escolherAba();
    } catch (err) { escAviso('erro', esc(err.message)); }
  });
  $('esc-sync').addEventListener('click', async () => {
    try {
      await api('/api/painel/sync/catalogo', { method: 'POST' });
      escAviso('ok', 'Sincronização iniciada. Acompanhe na Visão geral; quando terminar, os produtos colocados aparecem no site.');
      escolherAba();
    } catch (err) { escAviso('erro', esc(err.message)); }
  });

  // ---------- Visitas ----------
  let diasVisitas = 7;
  document.querySelector('[data-painel="visitas"]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dias]');
    if (!b) return;
    diasVisitas = Number(b.dataset.dias);
    document.querySelectorAll('[data-dias]').forEach((x) => {
      const ativo = x === b;
      x.className = `btn ${ativo ? 'btn-escuro' : 'btn-linha'} btn-pequeno`;
      x.style.color = ativo ? '' : 'var(--tinta)';
    });
    visitas();
  });
  async function visitas() {
    const r = await api(`/api/painel/visitas?dias=${diasVisitas}`).catch((e) => (aviso('erro', esc(e.message)), null));
    if (!r) return;
    const num = (n) => Number(n).toLocaleString('pt-BR');
    const pct = (a, b) => (b > 0 ? `${((a / b) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '0%');
    const dm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
    const maxDia = Math.max(1, ...r.porDia.map((d) => d.visitantes));
    const lista = (itens, vazio) => {
      const m = Math.max(1, ...itens.map((i) => i.total));
      return itens.map((i) => `<div class="vis-linha"><span title="${esc(i.nome)}">${esc(i.nome)}</span><strong>${num(i.total)}</strong><i><b style="width:${Math.round((i.total / m) * 100)}%"></b></i></div>`).join('') || `<p class="muted" style="margin:0">${vazio}</p>`;
    };
    const f = r.funil;
    const etapas = [['Visitaram o site', f.visitantes], ['Viram algum produto', f.viuProduto], ['Puseram no carrinho', f.carrinho], ['Abriram o fechamento da compra', f.fechamento], ['Fizeram o pedido', f.pedidos], ['Pagaram', f.pagos]];
    const aparelhos = r.celular + r.computador;
    $('vis').innerHTML = `
      <div class="cartoes">
        <div class="cartao-num"><strong>${num(r.visitantes)}</strong><span>visitantes em ${r.dias} dias</span></div>
        <div class="cartao-num"><strong>${num(r.paginas)}</strong><span>páginas vistas</span></div>
        <div class="cartao-num"><strong>${pct(r.celular, aparelhos)}</strong><span>pelo celular</span></div>
        <div class="cartao-num"><strong>${num(f.pagos)}</strong><span>pedidos pagos</span></div>
        <div class="cartao-num"><strong>${pct(f.pagos, f.visitantes)}</strong><span>dos visitantes compraram</span></div>
      </div>
      <div class="vis-grade">
        <div class="form-caixa" style="grid-column:1/-1">
          <h3>Visitantes por dia</h3>
          <div class="vis-barras" role="img" aria-label="Visitantes por dia">${r.porDia.map((d) => `<div style="height:${Math.max(d.visitantes ? 3 : 0, Math.round((d.visitantes / maxDia) * 100))}%" title="${dm(d.dia)}: ${num(d.visitantes)} visitante(s), ${num(d.paginas)} página(s)"></div>`).join('')}</div>
          <div class="vis-eixo"><span>${dm(r.porDia[0].dia)}</span><span>maior dia: ${num(maxDia === 1 && !r.visitantes ? 0 : maxDia)}</span><span>${dm(r.porDia[r.porDia.length - 1].dia)}</span></div>
        </div>
        <div class="form-caixa">
          <h3>Caminho até a compra</h3>
          ${etapas.map(([nome, n]) => `<div class="vis-linha"><span>${nome}</span><strong>${num(n)} <span class="muted" style="font-weight:400">(${pct(n, f.visitantes)})</span></strong><i><b style="width:${f.visitantes ? Math.min(100, Math.round((n / f.visitantes) * 100)) : 0}%"></b></i></div>`).join('')}
        </div>
        <div class="form-caixa"><h3>De onde vieram</h3>${lista(r.origens, 'Ainda sem visitas no período.')}</div>
        <div class="form-caixa"><h3>Produtos mais vistos</h3>${lista(r.produtosMaisVistos, 'Nenhum produto visto no período.')}</div>
        <div class="form-caixa"><h3>Páginas mais vistas</h3>${lista(r.paginasMaisVistas, 'Ainda sem visitas no período.')}</div>
      </div>
      <p class="muted" style="margin-top:16px;font-size:.9rem">Contagem própria do site, sem cookies. O visitante é contado uma vez por dia; quem volta em outro dia conta de novo. Robôs de busca não entram. A contagem começou quando esta versão foi implantada.
      ${r.medicao.ga4 || r.medicao.clarity ? `Também ligados: ${[r.medicao.ga4 && 'Google Analytics', r.medicao.clarity && 'Microsoft Clarity'].filter(Boolean).join(' e ')} (para quem aceita os cookies).` : 'Google Analytics e Microsoft Clarity ainda não estão ligados (variáveis GA4_ID e CLARITY_ID no Easypanel).'}</p>`;
  }

  // ---------- Carrinhos abandonados ----------
  function zap(a) {
    let d = String(a.telefone || '').replace(/\D/g, '');
    if (d.length < 10) return '';
    if (d.length <= 11) d = `55${d}`;
    const nome = (a.nome || '').trim().split(/\s+/)[0];
    const itens = a.itens.slice(0, 3).map((i) => i.nome).join(', ') + (a.itens.length > 3 ? ' e outros' : '');
    const texto = a.parou === 'pagamento'
      ? `Olá${nome ? `, ${nome}` : ''}! Aqui é da MCS. Vi que o seu pedido no nosso site (${itens}) ficou esperando o pagamento. Posso ajudar com alguma dúvida? Para concluir é só abrir: ${a.link}`
      : `Olá${nome ? `, ${nome}` : ''}! Aqui é da MCS. Vi que você começou uma compra no nosso site (${itens}) e não concluiu. Posso ajudar com alguma dúvida?`;
    return `https://wa.me/${d}?text=${encodeURIComponent(texto)}`;
  }
  async function abandonados() {
    const r = await api('/api/painel/abandonados').catch((e) => (aviso('erro', esc(e.message)), null));
    if (!r) return;
    $('aba-texto').textContent = `Quem começou a comprar no site e não concluiu: parou no preenchimento dos dados ou no pagamento. Aparece aqui depois de ${r.minutos} minutos parado. Quem só colocou produto no carrinho, sem informar contato, não aparece. Os dados de quem não comprou são apagados sozinhos depois de ${r.dias} dias.`;
    const tag = { aberto: ['a chamar', 'tag-esp'], contatado: ['contatado', 'tag-ok'], descartado: ['descartado', 'tag-nao'] };
    $('aba-lista').innerHTML = r.itens.map((a) => {
      const [rot, cor] = tag[a.situacao] || tag.aberto;
      const w = zap(a);
      return `<tr${a.situacao === 'descartado' ? ' style="opacity:.55"' : ''}>
        <td>${quando(a.quando)}</td>
        <td><strong>${esc(a.nome || 'Sem nome')}</strong>${a.telefone ? `<br>${esc(a.telefone)}` : ''}${a.email ? `<br><a href="mailto:${esc(a.email)}">${esc(a.email)}</a>` : ''}</td>
        <td>${a.itens.map((i) => `${i.quantidade} x ${esc(i.codigo)}<br><span class="muted" style="font-size:.85rem">${esc(i.nome)}</span>`).join('<br>')}</td>
        <td style="white-space:nowrap"><strong>${reais(a.valor)}</strong>${a.parou === 'pagamento' ? '<br><span class="muted" style="font-size:.82rem">com frete</span>' : '<br><span class="muted" style="font-size:.82rem">sem frete</span>'}</td>
        <td>${a.parou === 'pagamento' ? `no pagamento<br><span class="muted" style="font-size:.82rem">pedido ${esc(a.id.slice(2))}</span>` : 'no preenchimento'}</td>
        <td><span class="tag ${cor}">${rot}</span></td>
        <td style="white-space:nowrap">
          ${w ? `<a class="btn btn-faixa btn-pequeno" href="${esc(w)}" target="_blank" rel="noopener" data-ab="${esc(a.id)}" data-s="contatado">Chamar no WhatsApp</a>` : ''}
          ${a.situacao !== 'contatado' ? `<button class="btn btn-escuro btn-pequeno" data-ab="${esc(a.id)}" data-s="contatado">Marcar contatado</button>` : ''}
          <button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-ab="${esc(a.id)}" data-s="${a.situacao === 'descartado' ? 'aberto' : 'descartado'}">${a.situacao === 'descartado' ? 'Reabrir' : 'Descartar'}</button>
          ${a.parou === 'preenchimento' ? `<button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-ab="${esc(a.id)}" data-apagar="1" title="Apaga os dados deste cliente de vez">Apagar dados</button>` : ''}
        </td></tr>`;
    }).join('') || '<tr><td colspan="7" class="muted">Nenhum carrinho abandonado no momento.</td></tr>';
  }
  $('aba-lista').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ab]');
    if (!b) return;
    // O link do WhatsApp abre normalmente e a linha já fica como contatada.
    try {
      await api('/api/painel/abandonados', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.dataset.ab, situacao: b.dataset.s, apagar: !!b.dataset.apagar }) });
      abandonados();
    } catch (err) { aviso('erro', esc(err.message)); }
  });

  // ---------- Contatos do chat (v42) ----------
  function zapContato(c) {
    let d = String(c.telefone || '').replace(/\D/g, '');
    if (d.length < 10) return '';
    if (d.length <= 11) d = `55${d}`;
    const nome = (c.nome || '').trim().split(/\s+/)[0];
    return `https://wa.me/${d}?text=${encodeURIComponent(`Olá${nome ? `, ${nome}` : ''}! Aqui é da MCS. Vi que você tirou uma dúvida no chat do nosso site. Posso ajudar em mais alguma coisa?`)}`;
  }
  async function contatosChat() {
    const r = await api('/api/painel/contatos-chat').catch((e) => (aviso('erro', esc(e.message)), null));
    if (!r) return;
    const tag = { novo: ['a chamar', 'tag-esp'], contatado: ['contatado', 'tag-ok'], descartado: ['descartado', 'tag-nao'] };
    $('cont-lista').innerHTML = r.itens.map((c) => {
      const [rot, cor] = tag[c.situacao] || tag.novo;
      const w = zapContato(c);
      const perguntas = c.conversa.filter((m) => m.de === 'cliente').slice(-3);
      return `<tr${c.situacao === 'descartado' ? ' style="opacity:.55"' : ''}>
        <td>${quando(c.atualizadoEm)}</td>
        <td><strong>${esc(c.nome)}</strong><br>${esc(c.telefone)}<br><a href="mailto:${esc(c.email)}">${esc(c.email)}</a></td>
        <td style="max-width:420px">${perguntas.map((m) => `<div style="margin-bottom:4px">“${esc(m.texto)}”</div>`).join('') || '<span class="muted">—</span>'}${c.pagina ? `<span class="muted" style="font-size:.82rem">em ${esc(c.pagina)}</span>` : ''}</td>
        <td><span class="tag ${cor}">${rot}</span></td>
        <td style="white-space:nowrap">
          ${w ? `<a class="btn btn-faixa btn-pequeno" href="${esc(w)}" target="_blank" rel="noopener" data-ct="${esc(c.id)}" data-s="contatado">Chamar no WhatsApp</a>` : ''}
          ${c.situacao !== 'contatado' ? `<button class="btn btn-escuro btn-pequeno" data-ct="${esc(c.id)}" data-s="contatado">Marcar contatado</button>` : ''}
          <button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-ct="${esc(c.id)}" data-s="${c.situacao === 'descartado' ? 'novo' : 'descartado'}">${c.situacao === 'descartado' ? 'Reabrir' : 'Descartar'}</button>
          <button class="btn btn-linha btn-pequeno" style="color:var(--tinta)" data-ct="${esc(c.id)}" data-apagar="1" title="Apaga os dados deste contato de vez">Apagar dados</button>
        </td></tr>`;
    }).join('') || '<tr><td colspan="5" class="muted">Nenhum contato deixado no chat ainda.</td></tr>';
  }
  $('cont-lista').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ct]');
    if (!b) return;
    if (b.dataset.apagar && !confirm('Apagar os dados deste contato de vez?')) return;
    try {
      await api('/api/painel/contatos-chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.dataset.ct, situacao: b.dataset.s, apagar: !!b.dataset.apagar }) });
      contatosChat();
    } catch (err) { aviso('erro', esc(err.message)); }
  });

  // ---------- Pedidos de encomenda ----------
  async function encomendas() {
    const r = await api('/api/painel/encomendas').catch((e) => (aviso('erro', esc(e.message)), null));
    if (!r) return;
    $('enc-lista').innerHTML = r.itens.map((x) => `<tr>
      <td>${quando(x.criadoEm)}</td>
      <td><strong>${esc(x.codigo)}</strong><br><span class="muted" style="font-size:.85rem">${esc(x.produto)}</span></td>
      <td>${x.quantidade}</td>
      <td>${esc(x.nome)}<br>${esc(x.telefone)}${x.email ? `<br><a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : ''}</td>
      <td>${x.mensagem ? esc(x.mensagem) : ''}</td>
      <td><span class="tag ${x.situacao === 'nova' ? 'tag-esp' : 'tag-ok'}">${x.situacao}</span></td>
      <td><button class="btn ${x.situacao === 'nova' ? 'btn-faixa' : 'btn-linha'} btn-pequeno" ${x.situacao === 'nova' ? '' : 'style="color:var(--tinta)"'} data-e="${x.id}" data-s="${x.situacao === 'nova' ? 'atendida' : 'nova'}">${x.situacao === 'nova' ? 'Marcar como atendida' : 'Reabrir'}</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Nenhum pedido de encomenda ainda.</td></tr>';
  }
  $('enc-lista').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-e]');
    if (!b) return;
    try {
      await api(`/api/painel/encomendas/${b.dataset.e}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ situacao: b.dataset.s }) });
      encomendas();
    } catch (err) { aviso('erro', esc(err.message)); }
  });

  if (senha) api('/api/painel/status').then(abrir).catch(() => sair());
})();
