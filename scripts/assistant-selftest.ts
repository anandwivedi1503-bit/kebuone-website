import assert from "node:assert/strict";

import { detectScriptLanguage } from "../src/lib/assistantLanguages";
import {
  answerEvuddyQuestion,
  faqAnswer,
  publicAssistantIntent,
} from "../src/lib/assistantReply";
import { wantsFileSupportTicket, wantsOwnAccountHelp } from "../src/lib/riderAssistantIntent";

assert.equal(publicAssistantIntent("How do I book a scooter?"), null);
assert.equal(publicAssistantIntent("स्कूटर कैसे बुक करें?"), null);
assert.equal(publicAssistantIntent("What are the rental rates?"), null);

const openBooking = publicAssistantIntent("open booking");
assert.equal(openBooking?.navigate, true);
assert.equal(openBooking?.href, "/ride-options");

const hindiOpen = publicAssistantIntent("बुकिंग खोलो");
assert.equal(hindiOpen?.navigate, true);

const blocked = publicAssistantIntent("pay now for me");
assert.ok(blocked?.answer);
assert.equal(blocked?.navigate, undefined);

const rates = faqAnswer("What are the rental rates?", "en");
assert.ok((rates.score || 0) >= 2);
assert.match(rates.answer, /₹60\/hour/);
for (const dailyRate of ["₹199/day", "₹230/day", "₹249/day", "₹130/day"]) {
  assert.ok(rates.answer.includes(dailyRate), `Missing current rental rate: ${dailyRate}`);
}

const hindiBook = faqAnswer("स्कूटर कैसे बुक करें?", "hi");
assert.ok((hindiBook.score || 0) >= 2);
assert.match(hindiBook.answer, /KYC|कदम/);

const about = faqAnswer("About Us बताओ", "hi");
assert.ok((about.score || 0) >= 1);
assert.equal(about.href, "/about");

const specs = faqAnswer("scooter range and GPS", "en");
assert.ok((specs.score || 0) >= 2);
assert.match(specs.answer, /120/);

const siteMap = faqAnswer("वेबसाइट पर क्या-क्या है?", "hi");
assert.ok((siteMap.score || 0) >= 1);

const openAbout = publicAssistantIntent("open about");
assert.equal(openAbout?.href, "/about");
assert.equal(openAbout?.navigate, true);

const openPrivacy = publicAssistantIntent("open privacy");
assert.equal(openPrivacy?.href, "/privacy-policy");

assert.equal(detectScriptLanguage("नमस्ते स्कूटर बुक करें"), "hi");
assert.equal(detectScriptLanguage("तुम्ही कसे आहात"), "mr");
assert.equal(detectScriptLanguage("hello rates"), "en");

const ceo = faqAnswer("CEO कौन हैं?", "hi");
assert.ok((ceo.score || 0) >= 1);
assert.match(ceo.answer, /सुनील पाठक|Sunil Pathak/i);

assert.equal(wantsOwnAccountHelp("मेरी बुकिंग कैसी है?"), true);
assert.equal(wantsOwnAccountHelp("मैं नया रजिस्टर हुआ हूँ"), true);
assert.equal(wantsOwnAccountHelp("मेरा अकाउंट कैसा है?"), true);
assert.equal(wantsOwnAccountHelp("किराया कितना है?"), false);
assert.equal(wantsFileSupportTicket("शिकायत दर्ज करो स्कूटर नहीं चली"), true);
assert.equal(wantsFileSupportTicket("टिकट कैसे बनता है?"), false);

const unsignedOwnFaq = faqAnswer("मेरी बुकिंग", "hi");
assert.ok((unsignedOwnFaq.score || 0) >= 1);
assert.notEqual(unsignedOwnFaq.answer, "SIGNED_IN_STATUS_ONLY");

async function runAsyncCases() {
  const signedInStatus = await answerEvuddyQuestion([], "मेरी बुकिंग", "hi", {
    answer: "SIGNED_IN_STATUS_ONLY",
    href: "/book-bike",
  });
  assert.equal(signedInStatus.answer, "SIGNED_IN_STATUS_ONLY");

  const namasteWithRider = await answerEvuddyQuestion([], "नमस्ते", "hi", {
    answer: "SIGNED_IN_HELLO",
    href: "/register",
  });
  assert.equal(namasteWithRider.answer, "SIGNED_IN_HELLO");

  const guestNamaste = await answerEvuddyQuestion([], "नमस्ते", "hi", null);
  assert.match(guestNamaste.answer, /Eva/);
}

void runAsyncCases()
  .then(() => {
    const stillBlocked = publicAssistantIntent("pay now for me");
    assert.ok(stillBlocked?.answer);
    assert.equal(stillBlocked?.navigate, undefined);
    console.log("assistant self-test ok");
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
