import React, { useEffect, useState } from 'react';
import { Check, Cloud, CloudOff, Crown, LockKeyhole, LogIn, LogOut, ShieldCheck, UserRound, X } from 'lucide-react';

const syncLabel = state => ({
  connecting: 'CONNECTING',
  syncing: 'SYNCING',
  synced: 'CLOUD SYNCED',
  error: 'SYNC ISSUE',
  'signed-out': 'LOCAL ONLY',
  local: 'LOCAL ONLY',
}[state] || 'LOCAL ONLY');

const authErrorMessage = (caught, mode) => {
  const message = caught?.message || 'Authentication failed.';
  if (/email rate limit exceeded|rate limit.*email/i.test(message)) {
    return mode === 'signup'
      ? 'Supabase’s free email allowance is temporarily full. If this account was already created, switch to SIGN IN. Otherwise wait about one hour before trying once more.'
      : 'Supabase’s email allowance is temporarily full. Password login sends no email—stay on SIGN IN and use the password for your existing account.';
  }
  if (/password.*(?:weak|require|lower|upper|digit)/i.test(message)) {
    return 'Use at least 8 characters with an uppercase letter, a lowercase letter and a number.';
  }
  return message;
};

export function AccountButton({ user, profile, syncState, onClick }) {
  const owner = profile?.role === 'owner';
  return <button className="account-button" onClick={onClick} aria-label="Open LX account">
    {owner ? <Crown/> : user ? <Cloud/> : <UserRound/>}
    <span><b>{owner ? 'BOSS LX' : user ? 'LX MEMBER' : 'LX ACCOUNT'}</b><small>{syncLabel(syncState)}</small></span>
  </button>;
}

export function AccountPanel({ open, onClose, user, profile, configured, syncState, syncError, signIn, signUp, signOut }) {
  const [mode, setMode] = useState('signin');
  const [loginTier, setLoginTier] = useState('member');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setNotice('');
  }, [open, mode]);

  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'signin') {
        const data = await signIn({ email, password, expectedRole: loginTier });
        setNotice(data.profile?.role === 'owner' ? 'Boss LX verified. Owner controls are unlocked.' : 'Member connected. Your LX workspace is syncing.');
      } else {
        const data = await signUp({ email, password, displayName });
        setNotice(data.session
          ? 'Account created. Your LX workspace is syncing.'
          : 'Account created. Check your email to confirm the address, then sign in.');
      }
    } catch (caught) {
      setError(authErrorMessage(caught, mode));
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    setBusy(true);
    setError('');
    try {
      await signOut();
      setNotice('Signed out. Your local workspace remains on this device.');
    } catch (caught) {
      setError(caught.message || 'Sign out failed.');
    } finally {
      setBusy(false);
    }
  };

  return <div className={open ? 'account-overlay open' : 'account-overlay'} aria-hidden={!open}>
    <button className="account-backdrop" aria-label="Close account panel" onClick={onClose}/>
    <aside className="account-panel">
      <header><div><span><UserRound/></span><div><b>GINGER LX ACCOUNT</b><small>SECURE WORKSPACE SYNC</small></div></div><button aria-label="Close account panel" onClick={onClose}><X/></button></header>
      {!configured ? <div className="account-state"><CloudOff/><small>LOCAL MODE</small><h2>Supabase is not configured.</h2><p>Your shortlist still persists on this browser. Add the VITE_SUPABASE variables to enable accounts and cloud sync.</p></div>
        : user ? <div className={`account-state ${profile?.role === 'owner' ? 'owner' : ''}`}><div className="account-avatar">{profile?.role === 'owner' ? <Crown/> : 'LX'}</div><small>{profile?.role === 'owner' ? 'OWNER ACCESS · BOSS LX' : 'MEMBER ACCESS'}</small><h2>{profile?.display_name || user.user_metadata?.display_name || 'LX Member'}</h2><p>{user.email}</p><div className={`sync-card ${syncState}`}>{profile?.role === 'owner' ? <LockKeyhole/> : <Check/>}<span><b>{profile?.role === 'owner' ? 'OWNER CONTROLS ACTIVE' : syncLabel(syncState)}</b><small>{syncError || (profile?.role === 'owner' ? 'LX Pulse and owner-only controls are unlocked.' : 'Saved matches follow this account across devices.')}</small></span></div><button className="account-secondary" disabled={busy} onClick={leave}><LogOut/> Sign out</button></div>
        : <><div className="account-tabs"><button className={mode === 'signin' ? 'active' : ''} onClick={() => setMode('signin')}>SIGN IN</button><button className={mode === 'signup' ? 'active' : ''} onClick={() => setMode('signup')}>CREATE MEMBER</button></div><form className="account-form" onSubmit={submit}>{mode === 'signin' && <div className="login-tiers"><button type="button" className={loginTier === 'member' ? 'active' : ''} onClick={() => setLoginTier('member')}><UserRound/> Member login</button><button type="button" className={loginTier === 'owner' ? 'active owner' : ''} onClick={() => setLoginTier('owner')}><Crown/> Boss LX login</button></div>}{mode === 'signup' && <><p className="account-hint"><ShieldCheck/> Public registration creates a standard Ginger LX member account.</p><label><span>DISPLAY NAME</span><input value={displayName} onChange={event => setDisplayName(event.target.value)} placeholder="Mr LX" autoComplete="name" maxLength={80}/></label></>}<label><span>EMAIL</span><input type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" maxLength={254} required/></label><label><span>PASSWORD</span><input type="password" minLength="8" maxLength="128" value={password} onChange={event => setPassword(event.target.value)} placeholder="Minimum 8 characters" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} required/></label>{error && <p className="account-error">{error}</p>}{notice && <p className="account-notice">{notice}</p>}<button className="primary-cta" disabled={busy}>{busy ? 'CONNECTING…' : <>{mode === 'signin' ? (loginTier === 'owner' ? 'Unlock Boss LX' : 'Sign in as member') : 'Create member account'} <LogIn/></>}</button></form></>}
      <footer><ShieldCheck/> Credentials go directly to Supabase Auth. Ginger LX never stores your password.</footer>
    </aside>
  </div>;
}
