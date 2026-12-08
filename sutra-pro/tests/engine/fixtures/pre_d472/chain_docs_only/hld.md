# Brew Lab

## Purpose and scope

Brew Lab solves this: people can't see the menu or order ahead. This design covers every requirement in the PRD and nothing else.

## Pages

- The product is one page, index.html, with one section for each component below.

## Components

- **C1** see the menu with prices: builds and shows see the menu with prices. Covers R1.
- **C2** pre-order a coffee: builds and shows pre-order a coffee. Covers R2.
- **C3** find the shop: builds and shows find the shop. Covers R3.
- **C4** read the opening hours: builds and shows read the opening hours. Covers R4.

## Data flow

- Forms send what visitors type to the site owner by email; nothing is stored in the page.
- No outside service is called when the page loads.

## Hosting and deployment

The page is a single static file. It is uploaded to any static host and replaced on every release.

## Risks

- A form may send nothing if the email address is wrong; the owner checks the first message.
- A section may not fit a small phone screen; each section is checked at phone width.
