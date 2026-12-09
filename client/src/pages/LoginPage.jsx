import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Mail, Lock, Eye, EyeOff, LogIn } from 'lucide-react';
import AuthLayout from '../layouts/AuthLayout';
import BrandLogo from '../components/BrandLogo';
import { Alert, Button, IconButton, Input } from '../ui-kit';
import { useAuth } from '../context/AuthContext';
import { getErrorMessage } from '../services/api';
import { HOME_PATH } from '../config/modules';
import './LoginPage.css';

export default function LoginPage() {
  const { login, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [loading, setLoading] = useState(false);

  if (isAuthenticated) return <Navigate to={HOME_PATH} replace />;

  const update = (field) => (e) => {
    setForm((f) => ({ ...f, [field]: e.target.value }));
    setErrors((er) => ({ ...er, [field]: undefined }));
  };

  const validate = () => {
    const next = {};
    // Accepts a full email or a plain username (e.g. the dev seed login "admin")
    if (!form.email.trim()) next.email = 'Email or username is required';
    else if (/\s/.test(form.email.trim())) next.email = 'Enter a valid email or username';
    if (!form.password) next.password = 'Password is required';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    if (!validate()) return;
    setLoading(true);
    try {
      await login(form.email.trim(), form.password);
      navigate(location.state?.from?.pathname || HOME_PATH, { replace: true });
    } catch (err) {
      setServerError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <form className="login" onSubmit={onSubmit} noValidate>
        <div className="login__mobile-logo"><BrandLogo variant="badge" /></div>
        <div>
          <h2 className="login__title">Sign in</h2>
          <p className="login__subtitle">Use the account given to you by the administrator.</p>
        </div>

        {serverError && <Alert tone="danger" title="Could not sign in">{serverError}</Alert>}

        <Input
          label="Email or username"
          type="text"
          icon={Mail}
          placeholder="you@company.com"
          autoComplete="username"
          value={form.email}
          onChange={update('email')}
          error={errors.email}
          autoFocus
        />
        <Input
          label="Password"
          type={showPassword ? 'text' : 'password'}
          icon={Lock}
          placeholder="••••••••"
          autoComplete="current-password"
          value={form.password}
          onChange={update('password')}
          error={errors.password}
          right={
            <IconButton
              icon={showPassword ? EyeOff : Eye}
              label={showPassword ? 'Hide password' : 'Show password'}
              size="sm"
              onClick={() => setShowPassword((s) => !s)}
            />
          }
        />

        <Button type="submit" size="lg" block loading={loading} icon={LogIn}>Sign in</Button>

        <div className="login__roles">
          <p><strong>Admin</strong> – manages every module</p>
          <p><strong>MD</strong> – reviews AI agent work (read-only)</p>
        </div>
      </form>
    </AuthLayout>
  );
}
