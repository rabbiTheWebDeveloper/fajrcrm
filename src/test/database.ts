import { MongoMemoryServer } from "mongodb-memory-server"
import mongoose from "mongoose"
import { afterAll, beforeAll, beforeEach } from "vitest"

import { dbConnect } from "@/service/mongo"

/** Runs a test file against its own throwaway MongoDB. Never touches the database in .env. */
export function setupTestDatabase() {
  let server: MongoMemoryServer

  beforeAll(async () => {
    server = await MongoMemoryServer.create()
    process.env.MONGODB_CONNECTION_STRING = server.getUri("crm-test")
    await dbConnect()
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()))
  }, 60_000)

  beforeEach(async () => {
    await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})))
  })

  afterAll(async () => {
    await mongoose.disconnect()
    await server?.stop()
  })
}
