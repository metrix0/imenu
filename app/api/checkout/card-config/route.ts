export async function GET() {
    const publicKey = process.env.MERCADO_PAGO_PUBLIC_KEY?.trim();
    return Response.json({ publicKey }, { status: publicKey ? 200 : 503 });
}
