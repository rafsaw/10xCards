import { defineMiddleware } from "astro:middleware";
import { createClient } from "@/lib/supabase";
import { resolveRetentionState, retentionLocals } from "@/modules/retention/client";

const PROTECTED_ROUTES = ["/dashboard", "/generate", "/review", "/library", "/settings"];

export const onRequest = defineMiddleware(async (context, next) => {
  const supabase = createClient(context.request.headers, context.cookies);

  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    context.locals.user = user ?? null;
  } else {
    context.locals.user = null;
  }

  // Retention state: asked of the module, which owns the table, the invariant
  // (a row means pending & cancellable, even past retention_until) and the
  // fail-closed decision. Request-local state keeps its two fields, so the
  // module's "read-only because unknown" variant is discarded here.
  const retention = await resolveRetentionState({
    supabase,
    userId: context.locals.user?.id ?? null,
  });
  const { isReadOnly, retentionUntil } = retentionLocals(retention);
  context.locals.isReadOnly = isReadOnly;
  context.locals.retentionUntil = retentionUntil;

  if (PROTECTED_ROUTES.some((route) => context.url.pathname.startsWith(route))) {
    if (!context.locals.user) {
      return context.redirect("/auth/signin");
    }
  }

  return next();
});
