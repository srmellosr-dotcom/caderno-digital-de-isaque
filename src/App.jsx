import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import './style.css';

const CATEGORIES = ['Pessoal', 'Ideias', 'Trabalho', 'Estudos', 'Projetos'];
const EMPTY_NOTE = { title: '', content: '', category: 'Pessoal', is_favorite: false, image_paths: [] };

function formatDate(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value));
}

function excerpt(value, limit = 150) {
  const clean = (value || '').replace(/\s+/g, ' ').trim();
  return clean.length > limit ? clean.slice(0, limit).trimEnd() + '…' : clean;
}

export default function App() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [notes, setNotes] = useState([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [activeCategory, setActiveCategory] = useState('Todas');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState(EMPTY_NOTE);
  const [saving, setSaving] = useState(false);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [imagePreviews, setImagePreviews] = useState([]);
  const [toast, setToast] = useState('');
  const [mobileMenu, setMobileMenu] = useState(false);

  useEffect(() => {
    if (!supabase) { setAuthLoading(false); return undefined; }
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) setToast(error.message);
      setSession(data?.session ?? null);
      setAuthLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (session) carregarNotas();
    else setNotes([]);
  }, [session]);

  async function carregarNotas() {
    if (!supabase) return;
    setNotesLoading(true);
    const { data, error } = await supabase.from('notes').select('*').order('updated_at', { ascending: false });
    if (error) {
      setToast(error.message.includes('relation') ? 'Falta criar a tabela do caderno no Supabase. Siga o passo SQL indicado no GitHub.' : error.message);
    } else setNotes(data || []);
    setNotesLoading(false);
  }

  async function entrarComGoogle() {
    if (!supabase) return;
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } });
    if (error) setToast(error.message);
  }

  async function sair() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) setToast(error.message);
  }

  function novaAnotacao() {
    setEditingId(null);
    setDraft({ ...EMPTY_NOTE });
    setImagePreviews([]);
    setEditorOpen(true);
    setMobileMenu(false);
  }

  function editarAnotacao(note) {
    setEditingId(note.id);
    const paths = note.image_paths || [];
    setDraft({ title: note.title || '', content: note.content || '', category: note.category || 'Pessoal', is_favorite: !!note.is_favorite, image_paths: paths });
    setImagePreviews([]);
    if (paths.length) {
      const previews = await Promise.all(paths.map(async path => {
        const { data } = await supabase.storage.from('note-images').createSignedUrl(path, 3600);
        return data && data.signedUrl ? { path, url: data.signedUrl } : null;
      }));
      setImagePreviews(previews.filter(Boolean));
    }
    setEditorOpen(true);
  }

  async function adicionarImagens(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    const valid = files.filter(file => file.type.startsWith('image/') && file.size <= 5 * 1024 * 1024);
    if (valid.length !== files.length) setToast('Use imagens de até 5 MB cada.');
    if (!valid.length) return;
    setUploadingImages(true);
    const added = [];
    for (const file of valid) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-');
      const path = session.user.id + '/' + crypto.randomUUID() + '-' + safeName;
      const { error } = await supabase.storage.from('note-images').upload(path, file, { contentType: file.type, upsert: false });
      if (error) { setToast(error.message); continue; }
      const { data } = await supabase.storage.from('note-images').createSignedUrl(path, 3600);
      added.push({ path, url: data && data.signedUrl ? data.signedUrl : URL.createObjectURL(file) });
    }
    setDraft(current => ({ ...current, image_paths: [...(current.image_paths || []), ...added.map(item => item.path)] }));
    setImagePreviews(current => [...current, ...added]);
    setUploadingImages(false);
  }

  async function removerImagem(path) {
    const { error } = await supabase.storage.from('note-images').remove([path]);
    if (error) { setToast(error.message); return; }
    setDraft(current => ({ ...current, image_paths: (current.image_paths || []).filter(item => item !== path) }));
    setImagePreviews(current => current.filter(item => item.path !== path));
  }
  async function salvarAnotacao(event) {
    event.preventDefault();
    if (!draft.title.trim() && !draft.content.trim()) { setToast('Escreva um título ou o conteúdo da anotação.'); return; }
    setSaving(true);
    const payload = {
      title: draft.title.trim() || 'Sem título',
      content: draft.content.trim(),
      category: draft.category,
      is_favorite: draft.is_favorite,
      image_paths: draft.image_paths || [],
      user_id: session.user.id,
      updated_at: new Date().toISOString()
    };
    const request = editingId
      ? supabase.from('notes').update(payload).eq('id', editingId).select().single()
      : supabase.from('notes').insert(payload).select().single();
    const { data, error } = await request;
    if (error) setToast(error.message);
    else {
      setNotes(current => editingId
        ? current.map(note => note.id === editingId ? data : note).sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
        : [data, ...current]);
      setEditorOpen(false);
      setToast(editingId ? 'Anotação atualizada.' : 'Anotação salva com sucesso.');
    }
    setSaving(false);
  }

  async function excluirAnotacao(id) {
    if (!window.confirm('Tem certeza de que deseja excluir esta anotação?')) return;
    const { error } = await supabase.from('notes').delete().eq('id', id);
    if (error) setToast(error.message);
    else { setNotes(current => current.filter(note => note.id !== id)); setToast('Anotação excluída.'); }
  }

  async function alternarFavorito(note) {
    const { data, error } = await supabase.from('notes').update({ is_favorite: !note.is_favorite, updated_at: new Date().toISOString() }).eq('id', note.id).select().single();
    if (error) setToast(error.message);
    else setNotes(current => current.map(item => item.id === note.id ? data : item).sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)));
  }

  const filteredNotes = useMemo(() => notes.filter(note => {
    const matchesCategory = activeCategory === 'Todas' || note.category === activeCategory;
    const matchesFavorite = !favoritesOnly || note.is_favorite;
    const term = query.trim().toLocaleLowerCase('pt-BR');
    const matchesQuery = !term || (note.title + ' ' + note.content + ' ' + note.category).toLocaleLowerCase('pt-BR').includes(term);
    return matchesCategory && matchesFavorite && matchesQuery;
  }), [notes, activeCategory, favoritesOnly, query]);

  if (authLoading) return <main className="loading-screen"><div className="loader" /><p>Preparando seu caderno…</p></main>;

  if (!session) return (
    <main className="login-page">
      <section className="login-card">
        <div className="brand-mark">✎</div>
        <div className="eyebrow">SEU ESPAÇO PESSOAL</div>
        <h1>Caderno Digital<br /><span>de Isaque</span></h1>
        <p className="login-intro">Um lugar tranquilo para guardar ideias, anotações e momentos importantes.</p>
        <button className="google-button" onClick={entrarComGoogle}><span className="google-g">G</span> Entrar com Google</button>
        <div className="login-foot">SEU CADERNO, DO SEU JEITO</div>
      </section>
      <p className="login-caption">Feito para organizar o que importa.</p>
      {toast && <div className="toast">{toast}</div>}
    </main>
  );

  const displayName = session.user.user_metadata?.full_name || session.user.email?.split('@')[0] || 'Isaque';
  const initials = displayName.split(' ').map(part => part[0]).slice(0, 2).join('').toUpperCase();

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileMenu ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand"><div className="brand-mark small">✎</div><div><strong>Caderno Digital</strong><span>de Isaque</span></div></div>
        <button className="new-note-button" onClick={novaAnotacao}><span>＋</span> Nova anotação</button>
        <div className="nav-label">BIBLIOTECA</div>
        <nav className="side-nav">
          <button className={activeCategory === 'Todas' && !favoritesOnly ? 'active' : ''} onClick={() => { setActiveCategory('Todas'); setFavoritesOnly(false); setMobileMenu(false); }}><span>▤</span> Todas as anotações <small>{notes.length}</small></button>
          <button className={favoritesOnly ? 'active' : ''} onClick={() => { setFavoritesOnly(true); setActiveCategory('Todas'); setMobileMenu(false); }}><span>☆</span> Favoritas <small>{notes.filter(n => n.is_favorite).length}</small></button>
        </nav>
        <div className="nav-label category-label">CATEGORIAS</div>
        <nav className="side-nav category-nav">
          {CATEGORIES.map(category => <button key={category} className={activeCategory === category && !favoritesOnly ? 'active' : ''} onClick={() => { setActiveCategory(category); setFavoritesOnly(false); setMobileMenu(false); }}><span className="category-dot" />{category}<small>{notes.filter(n => n.category === category).length}</small></button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="profile-row"><div className="avatar">{initials}</div><div className="profile-info"><strong>{displayName}</strong><span>{session.user.email}</span></div></div>
          <button className="logout-button" onClick={sair}>↗ Sair da conta</button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="mobile-menu-button" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Abrir menu">☰</button>
          <div className="breadcrumb">Meu espaço <span>/</span> {favoritesOnly ? 'Favoritas' : activeCategory === 'Todas' ? 'Todas as anotações' : activeCategory}</div>
          <div className="topbar-right"><span className="secure-label">● Seus dados são privados</span><div className="avatar top-avatar">{initials}</div></div>
        </header>

        <section className="content-wrap">
          <div className="welcome-row"><div><div className="eyebrow">SEU ESPAÇO PESSOAL</div><h2>{favoritesOnly ? 'Suas favoritas' : activeCategory === 'Todas' ? 'Suas anotações' : activeCategory}</h2><p>Um espaço só seu para registrar o que importa.</p></div><button className="primary-button" onClick={novaAnotacao}>＋ Nova anotação</button></div>

          <div className="toolbar"><div className="search-box"><span>⌕</span><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar nas suas anotações…" aria-label="Buscar anotações" />{query && <button onClick={() => setQuery('')} aria-label="Limpar busca">×</button>}</div><div className="result-count">{filteredNotes.length} {filteredNotes.length === 1 ? 'anotação' : 'anotações'}</div></div>

          {notesLoading ? <div className="empty-state"><div className="loader" /><p>Carregando suas anotações…</p></div> : filteredNotes.length === 0 ? (
            <div className="empty-state"><div className="empty-icon">{query ? '⌕' : favoritesOnly ? '☆' : '✎'}</div><h3>{query ? 'Nada encontrado' : favoritesOnly ? 'Nenhuma favorita ainda' : notes.length ? 'Nenhuma anotação aqui' : 'Seu caderno começa agora'}</h3><p>{query ? 'Tente buscar por outra palavra.' : notes.length ? 'Experimente outra categoria ou crie uma nova anotação.' : 'Guarde aqui suas ideias, planos, lembretes e momentos especiais.'}</p>{!query && <button className="primary-button" onClick={novaAnotacao}>＋ Criar primeira anotação</button>}</div>
          ) : (
            <div className="notes-grid">{filteredNotes.map(note => <article className="note-card" key={note.id}><div className="note-card-top"><span className="note-category">{note.category}</span><button className={`favorite-button ${note.is_favorite ? 'is-favorite' : ''}`} onClick={() => alternarFavorito(note)} aria-label={note.is_favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}>{note.is_favorite ? '★' : '☆'}</button></div><button className="note-open" onClick={() => editarAnotacao(note)}><h3>{note.title || 'Sem título'}</h3><p>{excerpt(note.content) || 'Anotação sem conteúdo.'}</p></button><div className="note-card-bottom"><span>Atualizada em {formatDate(note.updated_at || note.created_at)}</span><div><button onClick={() => editarAnotacao(note)} aria-label="Editar anotação">Editar</button><button className="delete-link" onClick={() => excluirAnotacao(note.id)} aria-label="Excluir anotação">Excluir</button></div></div></article>)}</div>
          )}
          <footer className="main-footer">Caderno Digital de Isaque <span>•</span> Suas ideias, sempre com você.</footer>
        </section>
      </main>

      {mobileMenu && <button className="mobile-overlay" onClick={() => setMobileMenu(false)} aria-label="Fechar menu" />}
      {editorOpen && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setEditorOpen(false); }}><form className="editor-modal" onSubmit={salvarAnotacao}><div className="modal-heading"><div><div className="eyebrow">{editingId ? 'EDITAR REGISTRO' : 'NOVO REGISTRO'}</div><h2>{editingId ? 'Editar anotação' : 'Nova anotação'}</h2></div><button type="button" className="close-button" onClick={() => setEditorOpen(false)} aria-label="Fechar">×</button></div><label className="field-label">Título<input autoFocus value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} placeholder="Dê um título à sua anotação…" maxLength={120} /></label><label className="field-label">Categoria<select value={draft.category} onChange={event => setDraft({ ...draft, category: event.target.value })}>{CATEGORIES.map(category => <option key={category}>{category}</option>)}</select></label><label className="field-label">Sua anotação<textarea value={draft.content} onChange={event => setDraft({ ...draft, content: event.target.value })} placeholder="Comece a escrever aqui…" rows={10} /></label><div className="image-upload-section"><div className="image-section-heading"><strong>Fotos e imagens</strong><span>Até 5 MB por imagem</span></div><label className="image-upload-button">＋ Adicionar imagens<input type="file" accept="image/*" multiple onChange={adicionarImagens} disabled={uploadingImages || saving} /></label>{uploadingImages && <p className="image-upload-status">Enviando imagens…</p>}{imagePreviews.length > 0 && <div className="image-preview-grid">{imagePreviews.map(item => <div className="image-preview" key={item.path}><img src={item.url} alt="Imagem anexada à anotação" /><button type="button" onClick={() => removerImagem(item.path)} aria-label="Remover imagem">×</button></div>)}</div>}</div><label className="favorite-check"><input type="checkbox" checked={draft.is_favorite} onChange={event => setDraft({ ...draft, is_favorite: event.target.checked })} /> Marcar como favorita</label><div className="modal-actions"><button type="button" className="cancel-button" onClick={() => setEditorOpen(false)}>Cancelar</button><button type="submit" className="primary-button" disabled={saving || uploadingImages}>{saving ? 'Salvando…' : 'Salvar anotação'}</button></div></form></div>}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
