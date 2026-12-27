import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../hooks/useAuth';
import { extractApiError } from '../services/api';
import { authService } from '../services/authService';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function Login() {
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginFormValues) => {
    setApiError(null);
    try {
      const data = await authService.login(values);
      setSession(data.token, data.user);
      toast.success(`Welcome back, ${data.user.name}!`);
      navigate('/match/demo');
    } catch (error) {
      setApiError(extractApiError(error, 'Invalid email or password.'));
    }
  };

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center py-8 sm:py-14">
      <div className="kb-card overflow-hidden">
        <div className="kb-accent-bar" />
        <div className="p-6 sm:p-8">
          <div className="mb-6 text-center">
            <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-accent-green/40 bg-gradient-to-br from-emerald-500/20 to-sky-500/20">
              <img src="/icon.svg" alt="" className="h-7 w-7" />
            </span>
            <h1 className="font-display text-2xl font-extrabold text-text-primary">
              Sign in to Krikbuzz <span className="kb-gradient-text">Live</span>
            </h1>
            <p className="mt-1 text-sm text-text-muted">
              Predict overs, climb the leaderboard, and join live fan chat.
            </p>
          </div>

          {apiError && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-accent-red/30 bg-accent-red/10 px-3.5 py-2.5 text-xs font-medium text-accent-red"
            >
              {apiError}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <div>
              <label htmlFor="login-email" className="mb-1.5 block text-xs font-semibold text-text-primary">
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                {...register('email')}
                placeholder="fan@example.com"
                className="h-11 w-full rounded-xl border border-border bg-bg-secondary px-3.5 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-blue focus:outline-none"
              />
              {errors.email && (
                <p className="mt-1 text-xs text-accent-red">{errors.email.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-xs font-semibold text-text-primary">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  {...register('password')}
                  placeholder="Enter your password"
                  className="h-11 w-full rounded-xl border border-border bg-bg-secondary pl-3.5 pr-11 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-blue focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.password && (
                <p className="mt-1 text-xs text-accent-red">{errors.password.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="kb-btn-primary flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-extrabold disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Log in
            </button>
          </form>

          <p className="mt-5 text-center text-xs text-text-muted">
            New to Krikbuzz Live?{' '}
            <Link to="/signup" className="font-semibold text-accent-green hover:underline">
              Create an account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
