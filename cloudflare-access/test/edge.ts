// A stand-in for Cloudflare's edge and the tunnel behind it, for a real browser: HTTPS at a public name, an Access
// session it ends at `/cdn-cgi/access/logout`, and every other request forwarded to Pi as cloudflared does.

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { type IncomingHttpHeaders, type IncomingMessage, request } from "node:http";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { CF_EMAIL_HEADER } from "../contract.server.ts";
import { CF_JWT_HEADER } from "../jwt.ts";
import { ACCESS_LOGOUT } from "../plugin.ts";
import { accessToken, type SigningKey } from "./cloudflare-stand-in.ts";

export const LOGGED_OUT = "You have been logged out of Access";

export interface Edge {
	/** Its origin: a browser resolves every name under `localhost` to this machine. */
	readonly origin: string;
	/** Every request that reached it, in order. */
	readonly requests: readonly string[];
	/** Whether the browser's Access session lives. */
	session: boolean;
	close(): Promise<void>;
}

/** Milliseconds each answer takes: the edge's own, and Pi's through the tunnel. */
export interface Delays {
	readonly edge: number;
	readonly tunnel: number;
	/** What the logout page takes on top: the session lives until it answers. */
	readonly logout: number;
}

export async function startEdge(piPort: number, key: SigningKey, email: string, delays: Delays): Promise<Edge> {
	const { cert, privateKey } = await certificate();
	const requests: string[] = [];
	const sockets = new Set<Duplex>();
	const server = createServer({ cert, key: privateKey });
	const forwarded = (req: IncomingMessage): IncomingHttpHeaders => ({
		...req.headers,
		host: `localhost:${piPort}`,
		"x-forwarded-for": "203.0.113.9",
		"x-forwarded-host": req.headers.host,
		"x-forwarded-proto": "https",
		[CF_JWT_HEADER]: accessToken(key, { email }),
		[CF_EMAIL_HEADER]: email,
	});
	const toPi = (req: IncomingMessage) =>
		request({ host: "127.0.0.1", port: piPort, path: req.url, method: req.method, headers: forwarded(req) });

	const edge = {
		origin: "",
		requests,
		session: true,
		close: async () => {
			for (const socket of sockets) socket.destroy();
			await new Promise((resolve) => server.close(resolve));
		},
	};
	server.on("connection", (socket) => {
		sockets.add(socket);
		socket.on("close", () => sockets.delete(socket));
	});
	server.on("request", async (req, res) => {
		requests.push(`${req.method} ${req.url}`);
		await sleep(delays.edge);
		if (req.url === ACCESS_LOGOUT) {
			await sleep(delays.logout);
			edge.session = false;
			res.setHeader("content-type", "text/html").end(`<title>Access</title><p>${LOGGED_OUT}</p>`);
			return;
		}
		if (!edge.session) {
			// The team's login page, on another origin.
			res.writeHead(302, { location: "https://login.invalid/" }).end();
			return;
		}
		await sleep(delays.tunnel);
		const up = toPi(req);
		up.on("response", (answer) => {
			res.writeHead(answer.statusCode ?? 502, answer.headers);
			answer.pipe(res);
		});
		up.on("error", () => res.destroy());
		req.pipe(up);
	});
	server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
		requests.push(`UPGRADE ${req.url}`);
		socket.on("error", () => socket.destroy());
		if (!edge.session) return socket.destroy();
		const up = toPi(req);
		up.on("upgrade", (answer, piSocket, piHead) => {
			const lines = ["HTTP/1.1 101 Switching Protocols"];
			for (let i = 0; i < answer.rawHeaders.length; i += 2)
				lines.push(`${answer.rawHeaders[i]}: ${answer.rawHeaders[i + 1]}`);
			socket.write(`${lines.join("\r\n")}\r\n\r\n`);
			socket.write(piHead);
			piSocket.write(head);
			piSocket.pipe(socket).pipe(piSocket);
			piSocket.on("error", () => socket.destroy());
			piSocket.on("close", () => socket.destroy());
			socket.on("close", () => piSocket.destroy());
		});
		up.on("response", (answer) => {
			socket.end(`HTTP/1.1 ${answer.statusCode} ${answer.statusMessage}\r\nconnection: close\r\n\r\n`);
			answer.resume();
		});
		up.on("error", () => socket.destroy());
		up.end();
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	edge.origin = `https://piroam.localhost:${(server.address() as AddressInfo).port}`;
	return edge;
}

/** A self-signed certificate made for this run; the browser is told to accept it. */
async function certificate(): Promise<{ cert: string; privateKey: string }> {
	const dir = await mkdtemp(join(tmpdir(), "cloudflare-access-cert-"));
	try {
		const [cert, key] = [join(dir, "cert.pem"), join(dir, "key.pem")];
		const subject = ["-subj", "/CN=piroam.localhost", "-addext", "subjectAltName=DNS:piroam.localhost"];
		const made = ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-keyout", key, "-out", cert];
		await promisify(execFile)("openssl", [...made, ...subject]);
		return { cert: await readFile(cert, "utf8"), privateKey: await readFile(key, "utf8") };
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}
