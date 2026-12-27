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

const signupSchema = z
  .object({
    name: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(120),
    email: z.string().email('Enter a valid email address.'),
    password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
    confirmPassword: z.string().min(1, 'Please confirm your password.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

type SignupFormValues = z.infer<typeof signupSchema>;

export default function Signup() {
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupFormValues>({
    resolver: zodResolver(signupSchema),
  });

  const onSubmit = async (values: SignupFormValues) => {
    setApiError(null);
    try {
      const data = await authService.signup({
        name: values.name,
        email: values.email,
        password: values.password,
      });
      setSession(data.token, data.user);
      toast.success(`Welcome to Krikbuzz Live, ${data.user.name}!`);
      navigate('/match/demo');
    } catch (error) {
      setApiError(extractApiError(error, 'Could not create your account.'));
    }
  };

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center py-8 sm:py-12">
      <div className="kb-card overflow-hidden">
        <div className="kb-accent-bar" />
        <div className="p-6 sm:p-8">
          <div className="mb-6 text-center">
            <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-accent-green/40 bg-gradient-to-br from-emerald-500/20 to-sky-500/20">
              <img src="/icon.svg" alt="" className="h-7 w-7" />
            </span>
            <h1 className="font-display text-2xl font-extrabold text-text-primary">
              Create your <span className="kb-gradient-text">fan account</span>
            </h1>
            <p className="mt-1 text-sm text-text-muted">
              Public signups always receive the standard fan role.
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
              <label htmlFor="signup-name" className="mb-1.5 block text-xs font-semibold text-text-primary">
                Full name
              </label>
              <input
                id="signup-name"
                type="text"
                autoComplete="name"
                {...register('name')}
                placeholder="Aarav Sharma"
                className="h-11 w-full rounded-xl border border-border bg-bg-secondary px-3.5 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-blue focus:outline-none"
              />
              {errors.name && <p className="mt-1 text-xs text-accent-red">{errors.name.message}</p>}
            </div>

            <div>
              <label htmlFor="signup-email" className="mb-1.5 block text-xs font-semibold text-text-primary">
                Email address
              </label>
              <input
                id="signup-email"
                type="email"
                autoComplete="email"
                {...register('email')}
                placeholder="fan@example.com"
                className="h-11 w-full rounded-xl border border-border bg-bg-secondary px-3.5 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-blue focus:outline-none"
              />
              {errors.email && <p className="mt-1 text-xs text-accent-red">{errors.email.message}</p>}
            </div>

            <div>
              <label htmlFor="signup-password" className="mb-1.5 block text-xs font-semibold text-text-primary">
                Password
              </label>
              <div className="relative">
                <input
                  id="signup-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  {...register('password')}
                  placeholder="At least 8 characters"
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
              <p className="mt-1 text-[11px] text-text-muted">Minimum 8 characters.</p>
              {errors.password && (
                <p className="mt-1 text-xs text-accent-red">{errors.password.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="signup-confirm" className="mb-1.5 block text-xs font-semibold text-text-primary">
                Confirm password
              </label>
              <input
                id="signup-confirm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                {...register('confirmPassword')}
                placeholder="Re-enter password"
                className="h-11 w-full rounded-xl border border-border bg-bg-secondary px-3.5 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-blue focus:outline-none"
              />
              {errors.confirmPassword && (
                <p className="mt-1 text-xs text-accent-red">{errors.confirmPassword.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="kb-btn-primary flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-extrabold disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Create Account
            </button>
          </form>

          <p className="mt-5 text-center text-xs text-text-muted">
            Already have an account?{' '}
            <Link to="/login" className="font-semibold text-accent-green hover:underline">
              Log in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
