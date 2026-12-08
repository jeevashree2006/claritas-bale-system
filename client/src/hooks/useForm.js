import { useCallback, useState } from 'react';
import { getErrorMessage } from '../services/api';

/**
 * Small form helper that maps the API's field errors ({ details: { field: msg } }) onto inputs.
 *   const form = useForm({ name: '' });
 *   <Input {...form.field('name')} label="Name" />
 *   await form.submit(() => api.post('/vendors', form.values));
 */
export default function useForm(initial) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const set = useCallback((name, value) => {
    setValues((v) => ({ ...v, [name]: value }));
    setErrors((e) => (e[name] ? { ...e, [name]: undefined } : e));
  }, []);

  const field = (name) => ({
    name,
    value: values[name] ?? '',
    onChange: (e) => set(name, e.target.value),
    error: errors[name],
  });

  const reset = useCallback((next = initial) => {
    setValues(next);
    setErrors({});
    setFormError('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Runs the request; on a 4xx it fills field errors and returns null instead of throwing. */
  const submit = async (request) => {
    setSubmitting(true);
    setFormError('');
    try {
      return await request();
    } catch (err) {
      const details = err?.response?.data?.details;
      if (details && typeof details === 'object') setErrors(details);
      setFormError(getErrorMessage(err));
      return null;
    } finally {
      setSubmitting(false);
    }
  };

  return { values, set, setValues, errors, setErrors, formError, setFormError, field, reset, submit, submitting };
}
