import path from 'node:path';
import multer from 'multer';
import { ROLES } from '../../config/roles.js';
import { ApiError, ok } from '../../utils/http.js';
import { securedRouter } from '../../utils/router.js';
import { parseId } from '../../utils/validate.js';
import { SUPPORTED_EXTENSIONS } from './report-parsers.js';
import * as svc from './uploaded-reports.service.js';

// Documents › Uploaded Reports – Admin only. Mounted at /api/uploaded-reports and /api/reports.
const r = securedRouter([ROLES.ADMIN]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: svc.MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.includes(ext)) return cb(new ApiError(400, `Only ${SUPPORTED_EXTENSIONS.join(', ')} files can be uploaded`));
    return cb(null, true);
  },
}).single('file');

// Turns multer's own errors (e.g. file too large) into readable 400s
const handleUpload = (req, res, next) => upload(req, res, (err) => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return next(new ApiError(400, `File is larger than ${svc.MAX_UPLOAD_BYTES / 1024 / 1024} MB`));
  if (err instanceof ApiError) return next(err);
  return next(new ApiError(400, err.message));
});

r.get('/', async (req, res) => ok(res, await svc.listReports(req.query)));
r.get('/templates/:type', async (req, res) => {
  const t = svc.templateCsv(req.params.type);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${t.name}"`);
  res.send(t.body);
});
r.get('/:id', async (req, res) => ok(res, await svc.getReport(parseId(req.params.id))));
r.get('/:id/rows', async (req, res) => ok(res, await svc.getReportRows(parseId(req.params.id), req.query)));
r.get('/:id/file', async (req, res) => {
  const file = await svc.getReportFile(parseId(req.params.id));
  res.download(file.path, file.name);
});
r.post('/upload', handleUpload, async (req, res) => ok(res, await svc.uploadReport(req.file, req.body, req), 'Report uploaded and validated', 201));
r.post('/:id/validate', async (req, res) => ok(res, await svc.validateReport(parseId(req.params.id), req), 'Validation finished'));
r.post('/:id/import', async (req, res) => ok(res, await svc.importReport(parseId(req.params.id), req), 'Import finished'));

export default r.router;
