import { Router } from 'express';
import Controller_Dashboard from '../controllers/controller_dashboard.js';
const router = Router();

router.get('/listar/:ano-:mes', Controller_Dashboard.Listar);
router.get('/imprimir-movimentacao-boname/:ano-:mes', Controller_Dashboard.ImprimirMovimentacaoBoname);

export default router;
