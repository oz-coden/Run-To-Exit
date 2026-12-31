import type { MessageConnection } from "@simpludify/network";
import { CommandSession } from "@simpludify/session";
import { fields, integerIn, oneOf, recordValue } from "@simpludify/validation";
import {
  emptyPlan,
  freeze,
  startRun,
  type Command,
  type Plan,
  type Stage,
} from "./model";
import { planSchema, rulesVersion, stageRevision } from "./plans";

interface PlanningState {
  plan: Plan;
  ready: string[];
  locked: boolean;
}
type Action =
  { kind: "edit"; actor: string; program: Command[] } | { kind: "ready" };

// A failed close listener must not interrupt work for other seats.
function forEachPort(
  ports: MessageConnection<string>[],
  visit: (port: MessageConnection<string>) => void,
) {
  const errors: unknown[] = [];
  for (const port of ports) {
    try {
      visit(port);
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length)
    throw new AggregateError(errors, "Planning room connection failures");
}

// This is the authority for one attempt. The host, never the payload, assigns seats.
export function planningRoom(stage: Stage, attempt: string) {
  if (
    !attempt ||
    stage.people.length < 2 ||
    stage.people.length > 4 ||
    new Set(stage.people.map((p) => p.id)).size !== stage.people.length
  )
    throw new Error("Expected an attempt and two to four distinct seats");
  stage = freeze(structuredClone(stage));
  const schema = planSchema(stage);
  const envelope = {
    attempt: oneOf(attempt),
    revision: integerIn(0, Number.MAX_SAFE_INTEGER),
    request: integerIn(1, Number.MAX_SAFE_INTEGER),
  };
  const edit = fields({
    ...envelope,
    kind: oneOf("edit"),
    actor: schema.actor,
    program: schema.program,
  });
  const ready = fields({ ...envelope, kind: oneOf("ready") });
  const session = new CommandSession<PlanningState, Action>(
    { plan: emptyPlan(stage), ready: [], locked: false },
    {
      // The decoder owns each program. Freeze new branches once and
      // retain unchanged programs across revisions.
      copy: freeze,
      allow: (actor, command, state) =>
        !state.locked &&
        (command.kind === "edit"
          ? actor === command.actor
          : !state.ready.includes(actor)),
      apply(actor, command, state) {
        if (command.kind === "edit")
          return {
            plan: { ...state.plan, [actor]: command.program },
            ready: [],
            locked: false,
          };
        const ready = [...state.ready, actor];
        return {
          plan: state.plan,
          ready,
          locked: ready.length === stage.people.length,
        };
      },
    },
  );
  for (const person of stage.people) session.join(person.id);
  const clients = new Map<string, MessageConnection<string>>();
  const last = new Map<
    string,
    { request: number; text: string; reply: string }
  >();
  let disposed = false;
  const snapshot = () =>
    JSON.stringify({
      kind: "snapshot",
      attempt,
      stage: stage.id,
      stageRevision,
      rules: rulesVersion,
      ...session.snapshot(),
    });
  function send(port: MessageConnection<string>, text: string) {
    if (port.closed) return;
    try {
      port.send(text);
    } catch {
      port.close();
    }
  }
  function receive(
    actor: string,
    port: MessageConnection<string>,
    text: string,
  ) {
    if (disposed || clients.get(actor) !== port) return;
    let message: ReturnType<typeof edit> | ReturnType<typeof ready>;
    try {
      if (text.length > 32768) throw new RangeError();
      const value = recordValue(JSON.parse(text));
      message = value.kind === "edit" ? edit(value) : ready(value);
    } catch {
      send(port, JSON.stringify({ kind: "error", reason: "invalid" }));
      return;
    }
    const previous = last.get(actor);
    if (previous && message.request <= previous.request) {
      send(
        port,
        previous.text === text
          ? previous.reply
          : JSON.stringify({
              kind: "error",
              reason: "sequence",
              request: message.request,
            }),
      );
      return;
    }
    const result = session.dispatch(actor, message.revision, message);
    const reply = JSON.stringify({
      kind: "result",
      attempt,
      request: message.request,
      ...result,
    });
    last.set(actor, { request: message.request, text, reply });
    if (!result.accepted) return send(port, reply);
    const recipients = [port];
    for (const client of clients.values())
      if (client !== port) recipients.push(client);
    forEachPort(recipients, (client) =>
      send(client, client === port ? reply : snapshot()),
    );
  }
  return {
    connect(actor: string, port: MessageConnection<string>) {
      if (
        disposed ||
        !session.has(actor) ||
        port.closed ||
        [...clients.values()].includes(port)
      )
        throw new Error("Invalid connection or participant");
      clients.get(actor)?.close();
      clients.set(actor, port);
      port.onClose(() => {
        if (clients.get(actor) === port) clients.delete(actor);
      });
      port.subscribe((text) => receive(actor, port, text));
      send(port, snapshot());
    },
    replay() {
      const { state } = session.snapshot();
      return state.locked ? startRun(stage, state.plan) : null;
    },
    dispose() {
      disposed = true;
      const ports = [...clients.values()];
      clients.clear();
      last.clear();
      forEachPort(ports, (port) => port.close());
    },
  };
}
