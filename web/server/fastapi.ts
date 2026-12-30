import { TRPCError } from "@trpc/server";
import { z } from "zod";

export const FASTAPI_URL = (
  process.env.FASTAPI_URL ??
  (process.env.NODE_ENV === "production" ? "http://app:8000" : "http://localhost:8001")
).replace(/\/$/, "");

export const jobInputSchema = z.object({
  lon: z.number().finite().min(-180).max(180),
  lat: z.number().finite().min(-90).max(90),
});

export type JobInput = z.infer<typeof jobInputSchema>;

const assignResponseSchema = z.object({
  job_id: z.number().int(),
  worker_id: z.number().int().nullable(),
  dist_m: z.number().nullable(),
});

export type AssignResponse = z.infer<typeof assignResponseSchema>;

/**
 * The single write path: POST /jobs on the FastAPI service.
 * The Next.js layer never writes to Postgres directly; FastAPI owns
 * assignment (SELECT ... FOR UPDATE SKIP LOCKED) and the transaction.
 */
export async function createJobViaFastApi(input: JobInput): Promise<AssignResponse> {
  let response: Response;
  try {
    response = await fetch(`${FASTAPI_URL}/jobs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lon: input.lon, lat: input.lat }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: `FastAPI is unreachable at ${FASTAPI_URL}/jobs: ${(error as Error).message}`,
    });
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new TRPCError({
      code: response.status >= 400 && response.status < 500 ? "BAD_REQUEST" : "BAD_GATEWAY",
      message: `POST /jobs failed (${response.status}): ${body.slice(0, 300)}`,
    });
  }

  const parsed = assignResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: "FastAPI returned an unexpected POST /jobs payload",
    });
  }
  return parsed.data;
}
