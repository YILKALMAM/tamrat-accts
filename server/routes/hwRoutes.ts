import { Router, type Request, type Response } from 'express';
import type Database from 'better-sqlite3';
import { requireInternal, type AuthContext } from '../middleware/auth';
import {
  HwPlatformError,
  advanceOrder,
  createOrder,
  createServer,
  createSupportTicket,
  deletePackage,
  deleteServer,
  getAssistantsOverview,
  getBillingSummary,
  getHardwareDashboard,
  getServerDetail,
  getSupportSummary,
  listCustomersSummary,
  listOrders,
  listPackages,
  listServers,
  meterAndBillOrder,
  recordInvoicePayment,
  releaseOrder,
  resizeOrder,
  resolveAlert,
  restartOrder,
  runAssistantCheck,
  stopOrder,
  toggleAssistant,
  toggleServerRunning,
  updateTicketStatus,
  upsertPackage,
} from '../services/hardwarePlatform';

function getIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || '127.0.0.1';
}

function handleHwError(res: Response, err: unknown, fallback: string) {
  if (err instanceof HwPlatformError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  const msg = err instanceof Error ? err.message : fallback;
  res.status(400).json({ error: msg || fallback });
}

export function createHwRouter(db: Database.Database, requireAuth: any) {
  const router = Router();

  router.get('/dashboard', requireAuth, (req: Request, res: Response) => {
    try {
      res.json(getHardwareDashboard(db, req.auth as AuthContext));
    } catch (err) {
      handleHwError(res, err, 'Could not load Home overview. Refresh the page and try again.');
    }
  });

  // Servers
  router.get('/servers', requireAuth, requireInternal, (_req: Request, res: Response) => {
    try {
      res.json({ servers: listServers(db) });
    } catch (err) {
      handleHwError(res, err, 'Could not load servers.');
    }
  });

  router.get('/servers/:id', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      res.json(getServerDetail(db, String(req.params.id)));
    } catch (err) {
      handleHwError(res, err, 'Could not load server details.');
    }
  });

  router.post('/servers', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      const server = createServer(db, req.auth as AuthContext, req.body || {}, getIp(req));
      res.status(201).json({ server });
    } catch (err) {
      handleHwError(res, err, 'Could not add the server. Check the numbers and try again.');
    }
  });

  router.post('/servers/:id/stop', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      const server = toggleServerRunning(db, req.auth as AuthContext, String(req.params.id), false, getIp(req));
      res.json({ server });
    } catch (err) {
      handleHwError(res, err, 'Could not stop the server.');
    }
  });

  router.post('/servers/:id/start', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      const server = toggleServerRunning(db, req.auth as AuthContext, String(req.params.id), true, getIp(req));
      res.json({ server });
    } catch (err) {
      handleHwError(res, err, 'Could not start the server.');
    }
  });

  router.delete('/servers/:id', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      res.json(deleteServer(db, req.auth as AuthContext, String(req.params.id), getIp(req)));
    } catch (err) {
      handleHwError(res, err, 'Could not delete the server.');
    }
  });

  router.post('/alerts/:id/resolve', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      res.json(resolveAlert(db, req.auth as AuthContext, String(req.params.id), getIp(req)));
    } catch (err) {
      handleHwError(res, err, 'Could not mark alert as done.');
    }
  });

  // Packages
  router.get('/packages', requireAuth, (req: Request, res: Response) => {
    try {
      const includeArchived = req.auth?.scope === 'internal' && req.query.includeArchived === 'true';
      res.json({ packages: listPackages(db, includeArchived) });
    } catch (err) {
      handleHwError(res, err, 'Could not load packages.');
    }
  });

  router.post('/packages', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      res.status(201).json({ package: upsertPackage(db, req.auth as AuthContext, req.body || {}, undefined, getIp(req)) });
    } catch (err) {
      handleHwError(res, err, 'Could not save the new package.');
    }
  });

  router.put('/packages/:id', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      res.json({ package: upsertPackage(db, req.auth as AuthContext, req.body || {}, String(req.params.id), getIp(req)) });
    } catch (err) {
      handleHwError(res, err, 'Could not update the package.');
    }
  });

  router.delete('/packages/:id', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      res.json(deletePackage(db, req.auth as AuthContext, String(req.params.id), getIp(req)));
    } catch (err) {
      handleHwError(res, err, 'Could not delete the package.');
    }
  });

  // Orders
  router.get('/orders', requireAuth, (req: Request, res: Response) => {
    try {
      res.json({ orders: listOrders(db, req.auth as AuthContext) });
    } catch (err) {
      handleHwError(res, err, 'Could not load orders.');
    }
  });

  router.post('/orders', requireAuth, (req: Request, res: Response) => {
    try {
      const order = createOrder(db, req.auth as AuthContext, req.body || {}, getIp(req));
      res.status(201).json({ order });
    } catch (err) {
      handleHwError(res, err, 'Could not place the order.');
    }
  });

  router.post('/orders/:id/advance', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      const order = advanceOrder(db, req.auth as AuthContext, String(req.params.id), req.body || {}, getIp(req));
      res.json({ order });
    } catch (err) {
      handleHwError(res, err, 'Could not move this order to the next step.');
    }
  });

  router.post('/orders/:id/stop', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      const order = stopOrder(db, req.auth as AuthContext, String(req.params.id), getIp(req));
      res.json({ order });
    } catch (err) {
      handleHwError(res, err, 'Could not stop this order.');
    }
  });

  router.post('/orders/:id/restart', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      const order = restartOrder(db, req.auth as AuthContext, String(req.params.id), getIp(req));
      res.json({ order });
    } catch (err) {
      handleHwError(res, err, 'Could not restart this order.');
    }
  });

  router.post('/orders/:id/resize', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      const order = resizeOrder(
        db,
        req.auth as AuthContext,
        String(req.params.id),
        String(req.body?.packageId || ''),
        getIp(req)
      );
      res.json({ order });
    } catch (err) {
      handleHwError(res, err, 'Could not resize this order.');
    }
  });

  router.post('/orders/:id/release', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      const order = releaseOrder(db, req.auth as AuthContext, String(req.params.id), getIp(req));
      res.json({ order });
    } catch (err) {
      handleHwError(res, err, 'Could not release this order.');
    }
  });

  router.post('/orders/:id/meter-and-bill', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      const invoice = meterAndBillOrder(db, req.auth as AuthContext, String(req.params.id), getIp(req));
      res.status(201).json(invoice);
    } catch (err) {
      handleHwError(res, err, 'Could not create the bill for this order.');
    }
  });

  // Customers
  router.get('/customers', requireAuth, requireInternal, (_req: Request, res: Response) => {
    try {
      res.json({ customers: listCustomersSummary(db) });
    } catch (err) {
      handleHwError(res, err, 'Could not load customers.');
    }
  });

  // Billing
  router.get('/billing', requireAuth, (req: Request, res: Response) => {
    try {
      res.json(getBillingSummary(db, req.auth as AuthContext));
    } catch (err) {
      handleHwError(res, err, 'Could not load billing information.');
    }
  });

  router.post('/billing/:id/pay', requireAuth, (req: Request, res: Response) => {
    try {
      res.json(recordInvoicePayment(db, req.auth as AuthContext, String(req.params.id), req.body || {}, getIp(req)));
    } catch (err) {
      handleHwError(res, err, 'Could not record payment.');
    }
  });

  // Support
  router.get('/support', requireAuth, (req: Request, res: Response) => {
    try {
      res.json(getSupportSummary(db, req.auth as AuthContext));
    } catch (err) {
      handleHwError(res, err, 'Could not load support articles and tickets.');
    }
  });

  router.post('/support/tickets', requireAuth, (req: Request, res: Response) => {
    try {
      res.status(201).json({ ticket: createSupportTicket(db, req.auth as AuthContext, req.body || {}) });
    } catch (err) {
      handleHwError(res, err, 'Could not send your support request.');
    }
  });

  router.put('/support/tickets/:id', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      res.json(updateTicketStatus(db, req.auth as AuthContext, String(req.params.id), String(req.body?.status || '')));
    } catch (err) {
      handleHwError(res, err, 'Could not update the ticket status.');
    }
  });

  // AI Assistants
  router.get('/assistants', requireAuth, requireInternal, (req: Request, res: Response) => {
    try {
      res.json(getAssistantsOverview(db, req.auth as AuthContext));
    } catch (err) {
      handleHwError(res, err, 'Could not load AI assistants.');
    }
  });

  router.post('/assistants/:key/toggle', requireAuth, requireInternal, async (req: Request, res: Response) => {
    try {
      res.json(
        await toggleAssistant(db, req.auth as AuthContext, String(req.params.key), Boolean(req.body?.running), getIp(req))
      );
    } catch (err) {
      handleHwError(res, err, 'Could not change assistant status.');
    }
  });

  router.post('/assistants/:key/run', requireAuth, requireInternal, async (req: Request, res: Response) => {
    try {
      const result = await runAssistantCheck(
        db,
        req.auth as AuthContext,
        String(req.params.key),
        String(req.body?.question || ''),
        getIp(req)
      );
      res.json({ result });
    } catch (err) {
      handleHwError(res, err, 'The assistant could not finish this check. Please try again in a moment.');
    }
  });

  return router;
}
