import "server-only"

import { UserModel } from "@/model/user-model"
import { dbConnect } from "@/service/mongo"

export async function hasUsers(): Promise<boolean> {
  await dbConnect()
  return (await UserModel.exists({})) !== null
}
