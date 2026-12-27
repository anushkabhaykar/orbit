import { EventEmitter } from 'node:events';

class OrbitNotificationHub extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(100);
  }

  emitUserNotification(userId, payload) {
    if (!userId) return;
    this.emit(`user:${userId}`, {
      type: 'notification',
      data: payload,
      timestamp: new Date().toISOString(),
    });
  }

  subscribeUser(userId, listener) {
    const channel = `user:${userId}`;
    this.on(channel, listener);
    return () => this.off(channel, listener);
  }

  emitJobProgress(jobId, payload) {
    if (!jobId) return;
    this.emit(`job:${jobId}`, {
      type: 'job_progress',
      data: payload,
      timestamp: new Date().toISOString(),
    });
  }

  subscribeJob(jobId, listener) {
    const channel = `job:${jobId}`;
    this.on(channel, listener);
    return () => this.off(channel, listener);
  }
}

export const notificationHub = new OrbitNotificationHub();

export function emitUserNotification(userId, payload) {
  return notificationHub.emitUserNotification(userId, payload);
}

export function subscribeUser(userId, listener) {
  return notificationHub.subscribeUser(userId, (ev) => {
    listener(ev?.data !== undefined ? ev.data : ev);
  });
}

export function emitJobProgress(jobId, payload) {
  return notificationHub.emitJobProgress(jobId, payload);
}

export function subscribeJob(jobId, listener) {
  return notificationHub.subscribeJob(jobId, (ev) => {
    listener(ev?.data !== undefined ? ev.data : ev);
  });
}
