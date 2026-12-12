export function campaignSheetEvents() {
  const subscribers = new Set();
  let heartbeat;

  function listen(response, readRevision, matches, invalidate) {
    response.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    });
    response.write("retry: 3000\n\n");
    let lastRevision;
    let change = 0;
    function send(keepAlive) {
      try {
        const current = readRevision();
        if (current === undefined || response.writableLength > 65536) {
          response.end();
          return;
        }
        const revision = invalidate ? ++change : current;
        if (lastRevision !== revision || keepAlive) {
          response.write(`id: ${revision}\ndata: ${revision}\n\n`);
          lastRevision = revision;
        }
      } catch (error) {
        console.error(error);
        response.end();
      }
    }
    const subscriber = { matches, send };
    subscribers.add(subscriber);
    heartbeat ??= setInterval(() => {
      for (const entry of subscribers) entry.send(true);
    }, 15000);
    response.once("close", () => {
      subscribers.delete(subscriber);
      if (subscribers.size === 0) {
        clearInterval(heartbeat);
        heartbeat = undefined;
      }
    });
    send(false);
  }

  return {
    subscribe(campaignId, response, readRevision) {
      listen(response, readRevision, (scope) => scope === campaignId, false);
    },
    subscribeChanges(response, isSignedIn, matches) {
      listen(response, () => (isSignedIn() ? 0 : undefined), matches, true);
    },
    notify(campaignId) {
      for (const entry of subscribers) {
        if (entry.matches(campaignId)) entry.send(false);
      }
    },
  };
}
