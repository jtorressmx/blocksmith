import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type Server, Socket } from 'node:net';

import type { McpStatus } from '../../shared/api.ts';
import type { LiveEvent } from '../../shared/live.ts';
import { eventSchema } from './events.ts';
import { discover, type Endpoint, reserve } from './registry.ts';

const maxBytes = 32 * 1024 * 1024;
const commandBytes = 128;

/** Bind proof of registry access to both peers' nonces and a single direction.
 * @param secret Per-pipe credential never sent to either socket.
 * @param role Handshake step being authenticated.
 * @param challenge Fresh random publisher and subscriber bytes.
 * @returns A fixed-length authentication tag.
 */
function proof(secret: string, role: 'subscribe' | 'ready', challenge: Buffer): Buffer {
   return createHmac('sha256', secret).update(role).update(challenge).digest();
}

/** Write a length-delimited UTF-8 payload or binary handshake frame.
 * @param socket Connected local peer.
 * @param body Raw protocol payload.
 * @returns Nothing. Oversized events close the connection without a partial write.
 */
function write(socket: Socket, body: Buffer): void {
   if (body.length > maxBytes) {
      socket.destroy();
      return;
   }
   const header = Buffer.alloc(4);
   header.writeUInt32BE(body.length);
   socket.write(Buffer.concat([header, body]));
}

/** Decode fragmented frames and discard malformed, oversized or stalled streams.
 * @param socket Peer to detach on protocol or transport errors.
 * @param limit Callback receiving no arguments and returning the current frame budget.
 * @param frame Callback receiving one complete bounded payload, throwing on invalid data.
 * @returns Nothing. An idle authenticated pipe does not keep the process alive.
 */
function read(socket: Socket, limit: () => number, frame: (data: Buffer) => void): void {
   const header = Buffer.alloc(4);
   let payload: Buffer | undefined;
   let offset = 0;
   socket.unref();
   socket.on('error', () => socket.destroy());
   socket.setTimeout(4000, () => socket.destroy());
   socket.on('data', (chunk: Buffer) => {
      try {
         let start = 0;
         while (start < chunk.length && !socket.destroyed) {
            const target = payload ?? header;
            const length = chunk.copy(target, offset, start);
            start += length;
            offset += length;
            if (offset !== target.length) break;
            offset = 0;
            if (!payload) {
               const size = header.readUInt32BE();
               if (!size || size > limit()) return socket.destroy();
               payload = Buffer.allocUnsafe(size);
            } else {
               socket.setTimeout(socket.writableNeedDrain ? 15000 : 0);
               frame(payload);
               payload = undefined;
            }
         }
         if (offset || payload) socket.setTimeout(15000);
      } catch {
         socket.destroy();
      }
   });
}

type Snapshot = () => LiveEvent | undefined;
type Enqueue = (event?: LiveEvent) => void;

/** Keep one pending event per observer, collapsing missed batches into current geometry.
 * @param socket Authenticated subscriber.
 * @param snapshot Callback receiving no arguments and returning the current draft when present.
 * @returns A deferred writer accepting a public event or no argument for resynchronization.
 */
function writer(socket: Socket, snapshot: Snapshot): Enqueue {
   let pending: LiveEvent | 'sync' | undefined;
   let scheduled: NodeJS.Immediate | undefined;

   /** Flush after the MCP handler or the previous socket write has completed. No inputs.
    * @returns Nothing. Failures affect this observer only.
    */
   function flush(): void {
      scheduled = undefined;
      if (!pending || socket.destroyed || socket.writableNeedDrain) return;
      try {
         const next = pending;
         pending = undefined;
         const event = next === 'sync' ? snapshot() : next;
         if (event) write(socket, Buffer.from(JSON.stringify(event)));
         socket.setTimeout(socket.writableNeedDrain ? 15000 : 0);
      } catch {
         socket.destroy();
      }
   }

   socket.on('drain', () => {
      socket.setTimeout(0);
      flush();
   });
   socket.once('close', () => clearImmediate(scheduled));
   return (event) => {
      if (socket.destroyed) return;
      if (!event) {
         if (
            !pending ||
            pending === 'sync' ||
            pending.type === 'segment' ||
            pending.type === 'activity'
         )
            pending = 'sync';
      } else if (pending && (event.type === 'segment' || event.type === 'activity')) {
         pending = 'sync';
      } else {
         pending = event;
      }
      if (!socket.writableNeedDrain) scheduled ??= setImmediate(flush);
   };
}

/** Expose one MCP project to authenticated local subscribers, independent of stdio.
 * @param sessionId Public session UUID.
 * @param projectId Saved project UUID.
 * @param snapshot Callback receiving no arguments and returning a current snapshot when available.
 * @returns Observation status, asynchronous event delivery, lease updates and cleanup.
 */
export function publish(sessionId: string, projectId: string, snapshot: Snapshot) {
   const peers = new Set<Socket>();
   const observers = new Map<Socket, Enqueue>();
   let lease: ReturnType<typeof reserve> | undefined;
   let server: Server | undefined;

   /** Stop discovery and detach all peers without waiting on them. No inputs.
    * @returns Nothing.
    */
   function close(): void {
      server?.close();
      server = undefined;
      for (const peer of peers) peer.destroy();
      observers.clear();
      lease?.close();
      lease = undefined;
   }

   try {
      const endpoint = reserve(sessionId, projectId);
      lease = endpoint;
      server = createServer((socket) => {
         peers.add(socket);
         socket.once('close', () => {
            peers.delete(socket);
            observers.delete(socket);
         });
         const nonce = randomBytes(32);
         read(
            socket,
            () => commandBytes,
            (body) => {
               const enqueue = observers.get(socket);
               if (enqueue) {
                  if (!body.equals(Buffer.from('resync'))) return socket.destroy();
                  enqueue();
                  return;
               }
               if (body.length !== 64) return socket.destroy();
               const challenge = Buffer.concat([nonce, body.subarray(0, 32)]);
               const expected = proof(endpoint.secret, 'subscribe', challenge);
               if (!timingSafeEqual(body.subarray(32), expected)) return socket.destroy();
               write(socket, proof(endpoint.secret, 'ready', challenge));
               const deliver = writer(socket, snapshot);
               observers.set(socket, deliver);
               deliver();
            }
         );
         write(socket, nonce);
      });
      server.maxConnections = 16;
      server.on('error', close);
      server.listen(endpoint.path, () => lease?.start()).unref();
   } catch {
      close();
   }

   return {
      /** Check for authenticated app connections. No inputs.
       * @returns Whether a visible subscriber is attached.
       */
      observed(): boolean {
         return observers.size > 0;
      },
      /** Enqueue a completed operation for current observers.
       * @param event Public event for this project and session.
       * @returns Nothing.
       */
      send(event: LiveEvent): void {
         for (const enqueue of observers.values()) enqueue(event);
      },
      /** Update discovery priority after a public activity change.
       * @param status Current work or idle connection.
       * @param revision Saved revision for active work.
       * @returns Nothing.
       */
      touch(status: McpStatus, revision?: number): void {
         lease?.touch(status, revision);
      },
      close,
   };
}

/** Authenticate one server and forward only validated messages matching the chosen session.
 * @param endpoint Selected private registry record.
 * @param receive Callback receiving complete validated live events.
 * @param onClose Callback receiving no arguments when the socket disconnects.
 * @returns A single pipe with connection state and synchronization controls.
 */
function connect(endpoint: Endpoint, receive: (event: LiveEvent) => void, onClose: () => void) {
   const socket = new Socket();
   const decoder = new TextDecoder('utf-8', { fatal: true });
   let challenge: Buffer | undefined;
   let ready = false;
   let drafting = false;
   socket.once('close', onClose);
   read(
      socket,
      () => (ready ? maxBytes : commandBytes),
      (body) => {
         if (!challenge) {
            if (body.length !== 32) return socket.destroy();
            const nonce = randomBytes(32);
            challenge = Buffer.concat([body, nonce]);
            write(socket, Buffer.concat([nonce, proof(endpoint.secret, 'subscribe', challenge)]));
            socket.setTimeout(4000);
            return;
         }
         if (!ready) {
            const expected = proof(endpoint.secret, 'ready', challenge);
            if (body.length !== expected.length || !timingSafeEqual(body, expected))
               return socket.destroy();
            ready = true;
            return;
         }
         const event = eventSchema.parse(JSON.parse(decoder.decode(body)));
         if (event.sessionId !== endpoint.sessionId || event.projectId !== endpoint.projectId)
            return socket.destroy();
         drafting =
            event.type === 'segment' || event.type === 'snapshot' || event.type === 'activity';
         receive(event);
      }
   );
   socket.connect(endpoint.path);
   return {
      path: endpoint.path,
      /** Check whether this publisher completed authentication. No inputs.
       * @returns True only while its authenticated pipe remains open.
       */
      connected(): boolean {
         return ready && !socket.destroyed;
      },
      /** Keep the same publisher during a handshake or an active draft. No inputs.
       * @returns Whether discovery can wait.
       */
      pinned(): boolean {
         return !ready || drafting;
      },
      /** Ask the publisher to replace the current model. No inputs.
       * @returns Nothing. A fresh connection already begins with a snapshot.
       */
      resync(): void {
         if (ready && !socket.destroyed && !socket.writableNeedDrain)
            write(socket, Buffer.from('resync'));
      },
      /** Detach the transport, suppressing any queued data. No inputs.
       * @returns Nothing.
       */
      close(): void {
         socket.destroy();
      },
   };
}

/** Follow one proposal at a time, rediscovering its publisher after unexpected closure.
 * @param projectId Saved project UUID to watch.
 * @param receive Callback receiving validated events, starting at the current geometry.
 * @param disconnected Callback receiving no arguments to invalidate the previous stream.
 * @returns Snapshot request and cancellation controls for a shared app subscription.
 */
export function subscribe(
   projectId: string,
   receive: (event: LiveEvent) => void,
   disconnected: () => void
) {
   const failures = new Map<string, number>();
   let current: ReturnType<typeof connect> | undefined;

   /** Prefer a live draft over idle activity, backing off unreachable endpoints. No inputs.
    * @returns Nothing.
    */
   function seek(): void {
      if (current?.pinned()) return;
      const now = Date.now();
      for (const [path, until] of failures) if (until <= now) failures.delete(path);
      const next = discover(projectId).find((entry) => !failures.has(entry.path));
      if (!next || current?.path === next.path || (current && next.status === 'connected')) return;
      current?.close();
      try {
         const peer = connect(next, receive, () => {
            if (current !== peer) return;
            current = undefined;
            failures.set(next.path, Date.now() + 2000);
            disconnected();
         });
         current = peer;
      } catch {
         current = undefined;
         failures.set(next.path, now + 2000);
      }
   }

   seek();
   const timer = setInterval(seek, 500).unref();
   return {
      /** Report the connection independently of any published geometry. No inputs.
       * @returns Whether the selected publisher has authenticated.
       */
      connected(): boolean {
         return current?.connected() ?? false;
      },
      /** Request a full state after a gap or a viewer reconnect. No inputs.
       * @returns Nothing.
       */
      resync(): void {
         current?.resync();
      },
      /** Release discovery and the shared transport immediately. No inputs.
       * @returns Nothing.
       */
      close(): void {
         clearInterval(timer);
         current?.close();
         current = undefined;
      },
   };
}
