"use client"

import { MessageCirclePlusIcon, MessagesSquareIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import type { InboxView } from "@/config/crm"
import { cn } from "@/lib/utils"

import { useNewChat, useOpenChat } from "../hooks"
import { ConnectionNotice } from "./connection-notice"
import { ConversationList } from "./conversation-list"
import { NewChatDialog } from "./new-chat-dialog"
import { Thread } from "./thread"

export type InboxUser = { id: string; name: string; inboxes: InboxView[]; canManageNumbers: boolean }

export function InboxScreen({ user, view }: { user: InboxUser; /** Null for all chats. */ view: InboxView | null }) {
  const { chatId, openChat } = useOpenChat()
  const { phone, setNewChat } = useNewChat()

  return (
    <div className="flex h-full flex-col border-t">
      <ConnectionNotice canManageNumbers={user.canManageNumbers} />
      <div className="flex min-h-0 flex-1">
        {/* Narrow screens show one side at a time. */}
        <section
          aria-label="Chats"
          className={cn("w-full shrink-0 border-r bg-card md:block md:w-80 lg:w-90", chatId && "hidden")}
        >
          <ConversationList view={view} openId={chatId} onOpen={openChat} onNewChat={setNewChat} inboxes={user.inboxes} canManageNumbers={user.canManageNumbers} />
        </section>
        <section aria-label="Open chat" className={cn("min-w-0 flex-1", !chatId && "hidden md:block")}>
          {chatId ? (
            <Thread key={chatId} conversationId={chatId} user={user} onClose={() => openChat(null)} />
          ) : (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessagesSquareIcon />
                </EmptyMedia>
                <EmptyTitle>Pick a chat</EmptyTitle>
                <EmptyDescription>Teammates see that you read it as soon as you open it.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" onClick={() => setNewChat("")}>
                  <MessageCirclePlusIcon />
                  Message a new number
                </Button>
              </EmptyContent>
            </Empty>
          )}
        </section>
      </div>
      <NewChatDialog
        open={phone !== null}
        onClose={() => setNewChat(null)}
        phone={phone ?? ""}
        category={view === "unsorted" ? null : view}
        onStarted={(id) => {
          setNewChat(null)
          openChat(id)
        }}
      />
    </div>
  )
}
