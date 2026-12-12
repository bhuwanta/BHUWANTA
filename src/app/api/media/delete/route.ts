import { NextRequest, NextResponse } from "next/server"
import { writeClient } from "@/lib/sanity"
import { requireCrmAction } from "@/lib/auth/permissions"

export async function POST(req: NextRequest) {
  try {
    // CRM staff with edit access only. This used getSession(), which trusts
    // the cookie without verifying it, and accepted ANY signed-in account —
    // including Real Estate customers — to rewrite the public site's media.
    try {
      await requireCrmAction('projects', 'edit')
    } catch {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { type, page, projectKey, brochureKey, targetField = "brochure" } = await req.json()
    
    if (type === "pdf" && page === "projects" && projectKey && brochureKey) {
      const docQuery = `*[_type == $page][0]{_id}`
      const sanityDoc = await writeClient.fetch(docQuery, { page })
      
      if (!sanityDoc?._id) {
        return NextResponse.json({ error: `Sanity document not found.` }, { status: 404 })
      }

      // Unset the specific pdf from the project's array
      await writeClient
        .patch(sanityDoc._id)
        .unset([`projectEntries[_key=="${projectKey}"].${targetField}[_key=="${brochureKey}"]`])
        .commit()

      return NextResponse.json({ success: true })
    }

    return NextResponse.json({ error: "Invalid request parameters" }, { status: 400 })
  } catch (error: unknown) {
    console.error("Delete Media Error:", error)
    return NextResponse.json({ error: "Failed to delete" }, { status: 500 })
  }
}
