export function createAdminController(service) {
  const binary = (response, value) => response.set({ 'Cache-Control': 'no-store',
    'Content-Type': value.mediaType, 'Content-Length': String(value.buffer.length),
    'Content-Disposition': 'attachment', 'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': 'sandbox' }).status(200).send(value.buffer);
  return Object.freeze({
    async dashboard(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ dashboard: await service.dashboard() });
    },
    async pending(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ applications: await service.pending(request.query) });
    },
    async application(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ application: await service.application(
        request.params.applicationId) });
    },
    async applicationEvents(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ events: await service.applicationEvents(
        request.params.applicationId, request.query) });
    },
    async document(request, response) {
      return binary(response, await service.document(request.params.applicationId, request.params.type));
    },
    async decide(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ application: await service.decide(
        request.auth.user.id, request.params.applicationId, request.body) });
    },
    async assignLevel(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ assignment: await service.assignLevel(
        request.auth.user.id, request.params.offerId, request.body) });
    },
    async users(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ users: await service.users(request.query) });
    },
    async user(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ user: await service.user(request.params.userId) });
    },
    async changeUserStatus(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ user: await service.changeUserStatus(
        request.auth.user.id, request.params.userId, request.body) });
    },
    async offers(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ offers: await service.offers(request.query) });
    },
    async availability(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ availability: await service.availability(request.query) });
    },
    async sessions(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ sessions: await service.sessions(request.query) });
    },
    async session(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ session: await service.session(request.params.sessionId) });
    },
    async incidents(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ incidents: await service.incidents(request.query) });
    },
    async incident(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ incident: await service.incident(request.params.incidentId) });
    },
    async reviewIncident(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ incident: await service.reviewIncident(
        request.auth.user.id, request.params.incidentId, request.body) });
    },
    async resolveIncident(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ incident: await service.resolveIncident(
        request.auth.user.id, request.params.incidentId, request.body) });
    },
    async credits(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ transactions: await service.credits(request.query) });
    },
    async audit(request, response) {
      response.set('Cache-Control', 'no-store').status(200).json({ events: await service.audit(request.query) });
    },
  });
}
