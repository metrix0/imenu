import { readReleaseSha } from "@/lib/dev/visual-release";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };
const encoder = new TextEncoder();
const maximumStreams = 8;
let streams = 0;

export async function GET(request: Request) {
    const sha = await readReleaseSha();
    if (!sha) return new Response(null, { status: 404, headers });
    if (streams >= maximumStreams) {
        return new Response(null, { status: 503, headers: { ...headers, "Retry-After": "15" } });
    }

    let cleanup = () => {};
    return new Response(new ReadableStream({
        start(controller) {
            streams++;
            const timer = setTimeout(() => close(), 55000);
            const heartbeat = setInterval(() => controller.enqueue(encoder.encode(": keepalive\n\n")), 15000);

            cleanup = () => {
                clearTimeout(timer);
                clearInterval(heartbeat);
                request.signal.removeEventListener("abort", close);
                streams--;
                cleanup = () => {};
            };
            function close() {
                cleanup();
                controller.close();
            }

            request.signal.addEventListener("abort", close, { once: true });
            if (request.signal.aborted) close();
            else controller.enqueue(encoder.encode(`data: ${sha}\n\n`));
        },
        cancel() {
            cleanup();
        },
    }), {
        headers: { ...headers, "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" },
    });
}
