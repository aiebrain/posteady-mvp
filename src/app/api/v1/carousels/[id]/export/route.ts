import { NextRequest } from "next/server";
import { exportCarousel } from "@/server/domain/phase2-ops";
import { jsonError, requireUser } from "@/server/http";
import { getRepository } from "@/server/repository";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireUser(req);
    const { id } = await context.params;
    const format = req.nextUrl.searchParams.get("format");
    const result = await exportCarousel(getRepository(), ctx.user.id, id);
    if (format === "pdf") {
      return new Response(new Uint8Array(result.pdf), {
        headers: {
          "content-type": "application/pdf",
          "content-disposition": `attachment; filename="card-news.pdf"`,
        },
      });
    }
    return new Response(new Uint8Array(result.zip), {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="${result.fileName}"`,
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
