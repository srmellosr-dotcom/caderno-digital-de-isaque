import React from 'react';
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export default function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return undefined;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  async function entrarComGoogle() {
    if (!supabase) return;
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
  }

  async function sair() {
    if (supabase) await supabase.auth.signOut();
  }

  return (
    <main className="page-shell">
      <section className="notebook-card">
        <div className="eyebrow">SEU ESPAÇO PESSOAL</div>
        <div className="book-icon" aria-hidden="true">✎</div>
        <h1>Caderno Digital<br /><span>de Isaque</span></h1>
        <p className="intro">Um lugar simples para guardar ideias, anotações e momentos importantes.</p>
        {!supabase ? (
          <p className="notice">A conexão com o Supabase ainda precisa ser configurada na hospedagem.</p>
        ) : loading ? (
          <p className="notice">Carregando...</p>
        ) : session ? (
          <div className="signed-in">
            <p>Olá, {session.user.user_metadata?.full_name || session.user.email}!</p>
            <p className="notice">Seu acesso está funcionando. Em breve, vamos montar as páginas do seu caderno.</p>
            <button className="secondary-button" onClick={sair}>Sair da conta</button>
          </div>
        ) : (
          <button className="google-button" onClick={entrarComGoogle}>
            <span className="google-g">G</span> Entrar com Google
          </button>
        )}
        <div className="card-footer">SEU CADERNO, DO SEU JEITO</div>
      </section>
      <footer>Feito para organizar o que importa.</footer>
    </main>
  );
}
