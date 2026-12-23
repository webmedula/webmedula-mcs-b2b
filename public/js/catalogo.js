(async function () {
  const { esc, api, cartao } = window.MCS;
  await window.MCS.iniciar('catalogo');

  const CHAVES = ['q', 'linha', 'aplicacao', 'tensao', 'tecnologia', 'cor', 'lado', 'estoque', 'ordenar', 'pagina'];
  const NOMES = { linha: 'Categoria', aplicacao: 'Aplicação', tensao: 'Tensão', tecnologia: 'Tecnologia', cor: 'Cor', lado: 'Lado' };
  const FACETAS = [
    ['linha', 'linhas', 'Categoria'],
    ['aplicacao', 'aplicacoes', 'Aplicação'],
    ['tensao', 'tensoes', 'Tensão'],
    ['tecnologia', 'tecnologias', 'Tecnologia'],
    ['cor', 'cores', 'Cor'],
    ['lado', 'lados', 'Lado'],
  ];

  const estado = Object.fromEntries(CHAVES.map((k) => [k, new URLSearchParams(location.search).get(k) || '']));
  const el = (id) => document.getElementById(id);
  let ultimo = null;

  function url() {
    const p = new URLSearchParams();
    for (const k of CHAVES) if (estado[k]) p.set(k, estado[k]);
    return p.toString();
  }

  function nomeDe(campo, slug) {
    const f = FACETAS.find((x) => x[0] === campo);
    const lista = f && ultimo ? ultimo.facetas[f[1]] : [];
    return lista.find((x) => x.slug === slug)?.valor || slug;
  }

  function filtros(r) {
    let html = '';
    for (const [campo, chave, titulo] of FACETAS) {
      const lista = r.facetas[chave];
      if (!lista.length) continue;
      if (campo === 'aplicacao' && lista.length > 8) {
        html += `<div class="filtro"><h3>${titulo}</h3><select data-campo="aplicacao" aria-label="${titulo}">
          <option value="">Todas</option>${lista.map((o) => `<option value="${esc(o.slug)}"${o.slug === estado.aplicacao ? ' selected' : ''}>${esc(o.valor)} (${o.total})</option>`).join('')}</select></div>`;
        continue;
      }
      html += `<fieldset class="filtro filtro-lista${campo === 'linha' ? ' filtro-cat' : ''}" style="border:0;margin:0"><legend class="sr">${titulo}</legend><h3>${campo === 'linha' ? 'Categorias' : titulo}</h3>
        <label><span><input type="radio" name="${campo}" value=""${!estado[campo] ? ' checked' : ''}>Todas</span><span></span></label>
        ${lista.map((o) => `<label><span><input type="radio" name="${campo}" value="${esc(o.slug)}"${o.slug === estado[campo] ? ' checked' : ''}>${esc(o.valor)}</span><span>${o.total}</span></label>`).join('')}
      </fieldset>`;
    }
    html += `<div class="filtro"><label><span><input type="checkbox" id="so-estoque"${estado.estoque ? ' checked' : ''}>Somente com estoque</span><span></span></label></div>`;
    el('filtros').innerHTML = html;
  }

  function ativos() {
    const chips = [];
    if (estado.q) chips.push(['q', `Busca: ${estado.q}`]);
    for (const k of Object.keys(NOMES)) if (estado[k]) chips.push([k, `${NOMES[k]}: ${nomeDe(k, estado[k])}`]);
    if (estado.estoque) chips.push(['estoque', 'Só com estoque']);
    el('ativos').innerHTML = chips
      .map(([k, t]) => `<button class="ativo-chip" data-limpar="${k}" aria-label="Remover filtro ${esc(t)}">${esc(t)} ✕</button>`)
      .join('') + (chips.length > 1 ? '<button class="ativo-chip" data-limpar="tudo">Limpar tudo</button>' : '');
  }

  function paginacao(r) {
    if (r.paginas <= 1) return (el('paginacao').innerHTML = '');
    const nums = [];
    for (let i = 1; i <= r.paginas; i++) if (i === 1 || i === r.paginas || Math.abs(i - r.pagina) <= 2) nums.push(i);
    let html = '';
    let ant = 0;
    for (const n of nums) {
      if (n - ant > 1) html += '<span style="padding:.5em">…</span>';
      html += `<button data-pagina="${n}"${n === r.pagina ? ' aria-current="page"' : ''}>${n}</button>`;
      ant = n;
    }
    el('paginacao').innerHTML = html;
  }

  async function carregar(rolar) {
    history.replaceState(null, '', `/catalogo${url() ? `?${url()}` : ''}`);
    el('grade').setAttribute('aria-busy', 'true');
    try {
      const r = await api(`/api/catalogo?${url()}`);
      ultimo = r;
      el('ordenar').value = estado.ordenar;
      el('contagem').textContent = `${r.total} ${r.total === 1 ? 'produto' : 'produtos'}`;
      const t = estado.linha ? nomeDe('linha', estado.linha) : estado.q ? `Resultados para “${estado.q}”` : estado.ordenar === 'novidades' ? 'Lançamentos' : 'Catálogo completo';
      el('titulo').textContent = t;
      document.title = `${t} · MCS`;
      filtros(r);
      ativos();
      el('grade').innerHTML = r.itens.length
        ? r.itens.map(cartao).join('')
        : `<div class="vazio" style="grid-column:1/-1"><h3 style="margin-bottom:8px">Nenhum produto com esses filtros</h3>
           <p class="muted">Tente tirar um filtro ou buscar pelo código do produto.</p>
           ${window.MCS.linkZap() ? `<a class="btn btn-escuro" href="${window.MCS.linkZap(`Olá! Procuro um produto que não achei no portal: ${estado.q || ''}`)}" target="_blank" rel="noopener">Perguntar no WhatsApp</a>` : ''}</div>`;
      paginacao(r);
      if (rolar) window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      el('grade').innerHTML = `<div class="vazio" style="grid-column:1/-1">Não foi possível carregar o catálogo: ${esc(e.message)}</div>`;
    } finally {
      el('grade').removeAttribute('aria-busy');
    }
  }

  el('filtros').addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'so-estoque') estado.estoque = t.checked ? '1' : '';
    else if (t.name) estado[t.name] = t.value;
    else if (t.dataset.campo) estado[t.dataset.campo] = t.value;
    estado.pagina = '';
    carregar(false);
  });
  el('ativos').addEventListener('click', (e) => {
    const k = e.target.closest('[data-limpar]')?.dataset.limpar;
    if (!k) return;
    if (k === 'tudo') for (const c of CHAVES) estado[c] = '';
    else estado[k] = '';
    estado.pagina = '';
    const busca = document.getElementById('busca-topo');
    if ((k === 'q' || k === 'tudo') && busca) busca.value = '';
    carregar(false);
  });
  el('paginacao').addEventListener('click', (e) => {
    const n = e.target.closest('[data-pagina]')?.dataset.pagina;
    if (!n) return;
    estado.pagina = n;
    carregar(true);
  });
  el('ordenar').addEventListener('change', (e) => {
    estado.ordenar = e.target.value;
    estado.pagina = '';
    carregar(false);
  });
  // v46: grade ou lista, lembrado neste navegador.
  const lerVista = () => { try { return localStorage.getItem('mcs-vista') === 'lista' ? 'lista' : 'grade'; } catch { return 'grade'; } };
  function aplicarVista(v) {
    el('grade').classList.toggle('lista', v === 'lista');
    document.querySelectorAll('[data-vista]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vista === v)));
    try { localStorage.setItem('mcs-vista', v); } catch { /* sem armazenamento */ }
  }
  document.querySelector('.vista').addEventListener('click', (e) => {
    const v = e.target.closest('[data-vista]')?.dataset.vista;
    if (v) aplicarVista(v);
  });
  aplicarVista(lerVista());

  el('abre-filtros').addEventListener('click', (e) => {
    const aberto = el('filtros').classList.toggle('aberto');
    e.currentTarget.setAttribute('aria-expanded', String(aberto));
  });

  carregar(false);
})();
