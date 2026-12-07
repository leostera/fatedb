import { SELF } from "cloudflare:test";
import { describe, expect, test } from "vitest";

const PASSPHRASE = "test-only-shared-passphrase";

async function loginCookie(): Promise<string> {
  const res = await SELF.fetch("https://todo.example/api/todo/login", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://todo.example" },
    body: JSON.stringify({ passphrase: PASSPHRASE }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.get("set-cookie")?.split(";", 1)[0];
  expect(cookie).toBeDefined();
  return cookie ?? "";
}

describe("shared-todo with fatedb/vitest", () => {
  test("creates and moves a task, notifies a live WebSocket client, and converges snapshot reads", async () => {
    const unauth = await SELF.fetch("https://todo.example/api/todo/snapshot");
    expect(unauth.status).toBe(401);

    const cookie = await loginCookie();

    // Open a WebSocket to TodoHubDO through SELF.fetch
    const wsRes = await SELF.fetch("https://todo.example/api/todo/ws", {
      headers: { cookie, origin: "https://todo.example", upgrade: "websocket" },
    });
    expect(wsRes.status).toBe(101);
    const socket = wsRes.webSocket;
    expect(socket).not.toBeNull();
    if (socket === null) return;
    socket.accept();

    const firstMessage = new Promise<string>((resolveMessage) => {
      socket.addEventListener("message", (event) => {
        if (typeof event.data === "string") resolveMessage(event.data);
      }, { once: true });
    });

    // Create a task through FateDB RPC
    const created = await SELF.fetch("https://todo.example/api/todo/tasks", {
      method: "POST",
      headers: { cookie, origin: "https://todo.example", "content-type": "application/json" },
      body: JSON.stringify({ title: "Ship fatedb/vitest", list: "todo:list:todo" }),
    });
    expect(created.status).toBe(200);
    const createdBody = await created.json<{
      taskId: string;
      txId: string;
      readToken: string;
    }>();
    expect(createdBody.txId).toMatch(/^fatedb:tx:[0-9A-Za-z]{22}$/);

    // Move the task to done — own-writes read token returns the updated board immediately
    const moved = await SELF.fetch(`https://todo.example/api/todo/tasks/${encodeURIComponent(createdBody.taskId)}/move`, {
      method: "POST",
      headers: {
        cookie,
        origin: "https://todo.example",
        "content-type": "application/json",
        "fatedb-read-token": createdBody.readToken,
      },
      body: JSON.stringify({ toList: "todo:list:done" }),
    });
    expect(moved.status).toBe(200);
    const movedBody = await moved.json<{ txId: string; readToken: string }>();
    expect(movedBody.txId).toMatch(/^fatedb:tx:[0-9A-Za-z]{22}$/);

    // Own-writes read sees the task in done right away
    const ryw = await SELF.fetch("https://todo.example/api/todo/snapshot", {
      headers: { cookie, "fatedb-read-token": movedBody.readToken },
    });
    expect(ryw.status).toBe(200);
    const rywBoard = await ryw.json<{ tasks: { id: string; title: string; list: string }[] }>();
    expect(rywBoard.tasks.find((t) => t.id === createdBody.taskId)).toMatchObject({
      title: "Ship fatedb/vitest",
      list: "todo:list:done",
    });

    // WebSocket hub broadcast the invalidation frame
    const rawFrame = await firstMessage;
    expect(JSON.parse(rawFrame)).toMatchObject({ type: "invalidate", graphId: "shared-todo" });
    socket.close();

    // Snapshot read waits for the index watermark to cover the move (no polling needed)
    const snapRes = await SELF.fetch("https://todo.example/api/todo/snapshot", {
      headers: { cookie, "fatedb-consistency": "snapshot", "fatedb-read-token": movedBody.readToken },
    });
    expect(snapRes.status).toBe(200);
    const snapBoard = await snapRes.json<{ tasks: { id: string; list: string }[] }>();
    expect(snapBoard.tasks.some((t) => t.id === createdBody.taskId && t.list === "todo:list:done")).toBe(true);
  });

  test("rejects cross-origin writes and invalid consistency headers", async () => {
    const cookie = await loginCookie();
    const crossOrigin = await SELF.fetch("https://todo.example/api/todo/tasks", {
      method: "POST",
      headers: { cookie, origin: "https://attacker.example", "content-type": "application/json" },
      body: JSON.stringify({ title: "forbidden", list: "todo:list:todo" }),
    });
    expect(crossOrigin.status).toBe(403);

    const badConsistency = await SELF.fetch("https://todo.example/api/todo/snapshot", {
      headers: { cookie, "fatedb-consistency": "eventually" },
    });
    expect(badConsistency.status).toBe(400);
  });
});
