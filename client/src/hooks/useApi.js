import { useCallback, useEffect, useState } from 'react';
import api, { getErrorMessage } from '../services/api';

/**
 * GET an endpoint on mount: const { data, loading, error, reload } = useApi('/vendors');
 * Pass `null` as url to skip the request.
 */
export default function useApi(url, { initial = null } = {}) {
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(!!url);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(url);
      setData(res.data.data);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, loading, error, reload: load };
}
