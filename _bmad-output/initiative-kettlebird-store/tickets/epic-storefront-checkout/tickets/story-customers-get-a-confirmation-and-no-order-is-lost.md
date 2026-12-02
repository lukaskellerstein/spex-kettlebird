---
id: 3
type: story
title: "Customers get a confirmation and no order is lost"
parent: epic-storefront-checkout
covers: [R6, R7, R8]
sources: []
companions: []
after: [2]
refined: true
hitl: false
risk: medium
---

# Customers get a confirmation and no order is lost

## Description

Every paid order sends the customer a confirmation email, and a daily check repairs what went wrong: missing orders, stale holds and unsent emails. Events for the OKRs are logged.

## Requirements

1. **Confirmation email** (R6)
   **Given** a newly saved paid order
   **When** the order commits
   **Then** one email goes to the customer with order number, lines, total, address and shop contact, sent after the commit
2. **Failed send is not a lost order** (R6)
   **Given** the mail service fails
   **When** an order is saved
   **Then** the order stays, the failure is recorded, and the daily check retries until sent, once
3. **Daily reconciliation** (R7)
   **Given** the provider lists a completed payment with no order
   **When** the daily job runs
   **Then** the order is created from it, or the owners are emailed when it cannot be
4. **Sweeps** (R7)
   **Given** expired holds and unsent emails
   **When** the daily job runs
   **Then** holds are released and emails retried; running the job twice changes nothing more
5. **OKR events** (R8)
   **Given** checkouts that start, complete and expire
   **When** they happen
   **Then** log events checkout_started, checkout_paid and checkout_expired are written with order or checkout id and no personal data, and orders carry source web
6. **Ready to ship** (R6, R7)
   **Given** the README
   **When** an owner reads it
   **Then** it states in plain steps how to set environment values, deploy, run the daily job, and lists the draft legal pages needing review

## Boundaries

- Must not change: order creation stays in the webhook path from the previous story.
- Out: shipping notice email, marketing mail.

## References

- parent — _bmad-output/initiative-kettlebird-store/tickets/epic-storefront-checkout/epic-storefront-checkout.md, R6-R8
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-7, AD-8
