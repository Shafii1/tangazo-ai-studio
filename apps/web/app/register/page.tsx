'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { AuthShell } from '@/components/auth-shell';
import { Alert, Button, Field } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

export default function RegisterPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password }),
      });
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to sign up.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title="Start creating today"
      subtitle="Get 30 free credits, no bank card required."
      footer={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-semibold text-mint-300 hover:text-mint-200">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-5">
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Field label="Your name">
          <input
            className="input"
            type="text"
            autoComplete="name"
            placeholder="Daudi Mwakalinga"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
          />
        </Field>
        <Field label="Email">
          <input
            className="input"
            type="email"
            autoComplete="email"
            placeholder="you@business.co.tz"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </Field>
        <Field label="Password" hint="At least 8 characters. Use a strong password.">
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            placeholder="••••••••"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={8}
            required
          />
        </Field>
        <Button type="submit" loading={loading} className="w-full" size="lg">
          Sign up free
        </Button>
        <p className="text-center text-xs leading-relaxed text-white/30">
          By continuing, you agree to the terms of use and privacy policy.
          We use AI; all videos must have the consent of any person shown.
        </p>
      </form>
    </AuthShell>
  );
}
