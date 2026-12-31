import { Types } from "mongoose"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { inboxViews } from "@/config/crm"
import { CrmActivityModel } from "@/model/crm-activity-model"
import { WaConversationModel } from "@/model/wa-conversation-model"
import { listErpLeads } from "@/service/erp"
import { setupTestDatabase } from "@/test/database"

import { addLead } from "./mutations"

vi.mock("next/server", () => ({ connection: vi.fn() }))
vi.mock("next/headers", () => ({ cookies: vi.fn(), headers: vi.fn() }))
vi.mock("next/navigation", () => ({ redirect: vi.fn() }))

setupTestDatabase()

const nadia = { id: String(new Types.ObjectId()), name: "Nadia", email: "nadia@example.com", role: "agent" as const, inboxes: [...inboxViews] }
const lead = { id: "1", name: "Karim", phone: "+8801700000001", sourceLabel: "Facebook" }
const erp = vi.fn<typeof fetch>()
const answer = (status: number, body: unknown) => erp.mockResolvedValue(Response.json(body, { status }))
const sent = () => JSON.parse(String(erp.mock.calls[0][1]?.body))

beforeEach(() => {
  erp.mockReset()
  vi.stubGlobal("fetch", erp)
  vi.stubEnv("ERP_API_URL", "https://erp.example.com/")
  vi.stubEnv("ERP_API_KEY", "test-key")
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const addChat = () =>
  WaConversationModel.create({ instance: "CRM", jid: "1@s.whatsapp.net", jids: ["1@s.whatsapp.net"], phone: "8801700000001", name: "Karim" })

describe("adding a lead", () => {
  it("sends it to the ERP with its source and who added it", async () => {
    answer(201, { created: true, lead })
    const result = await addLead(nadia, { phone: "01700-000001", source: "facebook", name: " Karim " })

    expect(result).toEqual({ created: true, message: "Karim is now a lead" })
    expect(erp.mock.calls[0][0]).toBe("https://erp.example.com/api/crm/leads")
    expect(erp.mock.calls[0][1]?.headers).toMatchObject({ authorization: "Bearer test-key" })
    expect(sent()).toMatchObject({
      clientNumber: "+8801700000001",
      leadSource: "facebook",
      clientName: "Karim",
      addedBy: { name: "Nadia", email: "nadia@example.com" },
    })
    expect(await CrmActivityModel.findOne({ type: "lead.added" }).lean()).toMatchObject({ userName: "Nadia", detail: "added Karim as a lead from Facebook" })
  })

  it("from a chat: the chat becomes a lead too, but keeps a stage someone chose", async () => {
    answer(201, { created: true, lead })
    const chat = await addChat()
    await addLead(nadia, { phone: "+8801700000001", source: "whatsapp", conversationId: String(chat._id) })
    expect((await WaConversationModel.findById(chat._id).lean())?.stage).toBe("new")

    await WaConversationModel.updateOne({ _id: chat._id }, { $set: { stage: "qualified" } })
    answer(200, { created: false, message: "This number is already a lead.", lead })
    const again = await addLead(nadia, { phone: "+8801700000001", source: "whatsapp", conversationId: String(chat._id) })
    expect(again).toEqual({ created: false, message: "This number is already a lead." })
    expect((await WaConversationModel.findById(chat._id).lean())?.stage).toBe("qualified")
  })

  it("asks the ERP nothing when the number or source is missing", async () => {
    await expect(addLead(nadia, { phone: "abc", source: "facebook" })).rejects.toThrow(/Enter a number like/)
    await expect(addLead(nadia, { phone: "01700000001", source: "" })).rejects.toThrow(/Choose where/)
    expect(erp).not.toHaveBeenCalled()
  })

  it("changes nothing here when the ERP does not save it", async () => {
    const chat = await addChat()
    const add = () => addLead(nadia, { phone: "01700000001", source: "facebook", conversationId: String(chat._id) })
    answer(400, { message: "Pick a lead source" })
    await expect(add()).rejects.toMatchObject({ status: 400, message: "Pick a lead source" })
    answer(401, { message: "Unauthorized" })
    await expect(add()).rejects.toMatchObject({ status: 502, message: expect.stringContaining("CRM_API_KEY") })
    answer(500, { message: "internal detail" })
    await expect(add()).rejects.toThrow("The ERP could not do this. Try again.")
    erp.mockRejectedValue(new Error("offline"))
    await expect(add()).rejects.toThrow(/Can't reach the ERP/)

    expect((await WaConversationModel.findById(chat._id).lean())?.stage).toBeNull()
    expect(await CrmActivityModel.countDocuments()).toBe(0)
  })
})

it("asks for leads with the chosen filters only", async () => {
  answer(200, { leads: [] })
  await listErpLeads({ page: 2, source: "website", status: "" })
  expect(erp.mock.calls[0][0]).toBe("https://erp.example.com/api/crm/leads?page=2&limit=50&sortBy=createdAt&source=website")
})
