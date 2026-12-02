package de.eimir.app;

import static org.junit.Assert.*;

import android.content.Context;
import android.content.res.Configuration;
import android.util.Base64;
import androidx.test.platform.app.InstrumentationRegistry;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Locale;
import com.nimbusds.jose.JWEObject;
import com.nimbusds.jose.JWEHeader;
import com.nimbusds.jose.JWEAlgorithm;
import com.nimbusds.jose.EncryptionMethod;
import com.nimbusds.jose.JOSEObjectType;
import com.nimbusds.jose.Payload;
import com.nimbusds.jose.crypto.DirectEncrypter;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

/** Interoperability against an envelope actually produced by the Python sender. */
public class PushPreviewTest {
    private final Context context = localized("de");

    private Context localized(String language) {
        Context target = InstrumentationRegistry.getInstrumentation().getTargetContext();
        Configuration configuration = new Configuration(target.getResources().getConfiguration());
        configuration.setLocale(Locale.forLanguageTag(language));
        return target.createConfigurationContext(configuration);
    }

    private byte[] fixtureKey() {
        byte[] key = new byte[32];
        for (int i = 0; i < key.length; i++) key[i] = (byte) i;
        return key;
    }

    private JSONObject fixture() throws Exception {
        try (java.io.InputStream input = InstrumentationRegistry.getInstrumentation().getContext()
                .getAssets().open("push-preview-v1.json")) {
            return new JSONObject(new String(readAsset(input), StandardCharsets.UTF_8));
        }
    }

    @Test public void pythonJweDecryptsIntoLocalizedReminderAndKiss() throws Exception {
        JSONObject fixture = fixture();
        PushActivation active = activation(fixture.getString("activationId"));
        byte[] key = fixtureKey();
        PushPreview reminder = PushPreview.decrypt(active, fixture.getJSONArray("cases").getJSONObject(0).getString("jwe"), key, 1100);
        PushPreview kiss = PushPreview.decrypt(active, fixture.getJSONArray("cases").getJSONObject(1).getString("jwe"), key, 1100);
        assertNotNull(reminder);
        assertNotNull(kiss);
        assertEquals("Alex hat die Erinnerung „Einkaufen“ erstellt.", reminder.body(context));
        assertEquals("Erinnerung ansehen", reminder.action(context));
        assertEquals("Alex hat dir einen Kuss geschickt.", kiss.body(context));
    }

    @Test public void wrongKeyActivationExpiryAlterationAndOversizeAreRejected() throws Exception {
        JSONObject fixture = fixture();
        PushActivation active = activation(fixture.getString("activationId"));
        byte[] key = fixtureKey();
        String compact = fixture.getJSONArray("cases").getJSONObject(0).getString("jwe");
        assertNull(PushPreview.decrypt(active, compact, new byte[32], 1100));
        assertNull(PushPreview.decrypt(activation("a2f26945-d3dc-4269-83ca-3fef46f90d34"), compact, key, 1100));
        assertNull(PushPreview.decrypt(active, compact, key, 1300));
        int point = compact.lastIndexOf('.') - 3;
        String changed = compact.substring(0, point) + (compact.charAt(point) == 'A' ? 'B' : 'A') + compact.substring(point + 1);
        assertNull(PushPreview.decrypt(active, changed, key, 1100));
        char[] huge = new char[3001];
        Arrays.fill(huge, 'a');
        assertNull(PushPreview.decrypt(active, new String(huge), key, 1100));
    }

    @Test public void aFutureAuthorizedKindKeepsItsSafeGenericWakeWithoutLeakingUnknownFields() throws Exception {
        JSONObject fixture = fixture();
        PushPreview preview = PushPreview.decrypt(activation(fixture.getString("activationId")),
            fixture.getJSONArray("cases").getJSONObject(2).getString("jwe"), fixtureKey(), 1100);
        assertNotNull(preview);
        assertEquals(context.getString(R.string.push_notification_body), preview.body(context));
        assertNull(preview.action(context));
    }

    @Test public void deviceKeyIsWrappedBoundToOwnerAndDeletedOnRetirement() throws Exception {
        PushActivation active = activation("b751cb5a-b266-4f10-a6b2-782f71bf92fb");
        Class<?> keys = Class.forName("de.eimir.app.PushPreviewKeys", true, context.getClassLoader());
        java.lang.reflect.Method clear = keys.getDeclaredMethod("clear", Context.class);
        java.lang.reflect.Method registration = keys.getDeclaredMethod("registrationKey", Context.class, PushActivation.class);
        clear.setAccessible(true); registration.setAccessible(true);
        clear.invoke(null, context);
        try {
            String value = (String) registration.invoke(null, context, active);
            java.io.File file = new java.io.File(context.getNoBackupFilesDir(), "eimir-push-preview-key");
            assertFalse(new String(java.nio.file.Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8).contains(value));
            assertEquals(value, registration.invoke(null, context, active));
            PushActivation other = new PushActivation("0f94bddd-bede-4676-a343-7202f117fef9", active.apiBaseUrl,
                "fcm", active.activationId, null);
            try { registration.invoke(null, context, other); fail("A new Account cannot reuse a preview key"); }
            catch (java.lang.reflect.InvocationTargetException rejected) { assertNotNull(rejected.getCause()); }
            PushActivation.save(context, active);
            PushActivation.clear(context);
            assertFalse(file.exists());
        } finally { clear.invoke(null, context); PushActivation.clear(context); }
    }

    @Test public void completeSenderCatalogHasConcreteLocalizedContentAndCanonicalActions() throws Exception {
        JSONObject catalog;
        try (java.io.InputStream input = InstrumentationRegistry.getInstrumentation().getContext()
                .getAssets().open("push-preview-catalog.json")) {
            catalog = new JSONObject(new String(readAsset(input), StandardCharsets.UTF_8));
        }
        JSONArray cases = catalog.getJSONArray("cases");
        PushActivation active = activation(catalog.getString("activationId"));
        for (int index = 0; index < cases.length(); index++) {
            JSONObject sample = cases.getJSONObject(index);
            PushPreview preview = PushPreview.decrypt(active, sample.getString("jwe"), fixtureKey(), 1100);
            assertNotNull(sample.getString("id"), preview);
            for (String language : new String[] {"de", "en"}) {
                Context locale = localized(language);
                assertEquals(sample.getString("id") + ": " + language,
                    sample.getJSONObject("expectedBody").getString(language), preview.body(locale));
                JSONObject actions = sample.getJSONObject("expectedAction");
                assertEquals(actions.isNull(language) ? null : actions.getString(language), preview.action(locale));
            }
        }
    }

    @Test public void contentIsStrictlyVersionedBoundedAndCannotEscapeThroughUnknownKinds() throws Exception {
        JSONObject value = new JSONObject()
            .put("v", 2).put("notificationId", "01a19706-45b8-741d-a0d2-3687565a6789")
            .put("kind", "COMMENT_CREATED").put("name", "Alex").put("title", "Our walk")
            .put("targetType", "MEMORY").put("digest", false).put("issuedAt", 1000).put("expiresAt", 1300)
            .put("body", "The actual comment");
        PushActivation active = activation(fixture().getString("activationId"));
        assertNotNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        value.put("v", 1);
        assertNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        // v3 requires its detail fields, so a v2 field set under v3 is rejected.
        value.put("v", 3);
        assertNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        value.put("v", 2).put("body", "Invisible\u202econtent");
        assertNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        value.put("body", new String(new char[181]).replace('\0', 'x'));
        assertNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        value.put("body", "Never display unknown content").put("kind", "FUTURE_REVIEWED_EVENT");
        PushPreview unknown = PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100);
        assertNotNull(unknown);
        assertEquals(context.getString(R.string.push_notification_body), unknown.body(context));
        assertNull(unknown.action(context));
        value.put("kind", "THINKING_OF_YOU");
        PushPreview gesture = PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100);
        assertNotNull(gesture);
        assertFalse(gesture.body(context).contains("Never display"));
    }

    @Test public void onlyAV4OperatorNoticeNamesItsTopicAndMayLiveForAnHour() throws Exception {
        JSONObject value = new JSONObject()
            .put("v", 4).put("notificationId", "01a19706-45b8-741d-a0d2-3687565a6789")
            .put("kind", "OPERATOR_ALERT").put("name", "").put("title", "")
            .put("targetType", "SUPPORT_REPORTS").put("digest", false).put("issuedAt", 1000).put("expiresAt", 4600)
            .put("body", "").put("when", "").put("place", "");
        PushActivation active = activation(fixture().getString("activationId"));
        PushPreview operator = PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100);
        assertNotNull(operator);
        assertEquals("SUPPORT_REPORTS", operator.operatorTopic());
        assertEquals(context.getString(R.string.push_operator_support_reports), operator.body(context));
        // A stalled push connection may deliver it late, within the hour.
        assertNotNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 4500));
        value.put("expiresAt", 4601);
        assertNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        // Below v4 an operator notice keeps the five-minute window and no topic.
        value.put("v", 3).put("expiresAt", 4600);
        assertNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        value.put("expiresAt", 1300).put("targetType", "");
        PushPreview neutral = PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100);
        assertNotNull(neutral);
        assertNull(neutral.operatorTopic());
        // A couple notice never gets the longer window, also on v4.
        value.put("v", 4).put("kind", "THINKING_OF_YOU").put("name", "Alex").put("expiresAt", 4600);
        assertNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        // A topic code outside the closed shape never reaches the tap.
        value.put("kind", "OPERATOR_ALERT").put("name", "").put("targetType", "support reports");
        PushPreview odd = PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100);
        assertNotNull(odd);
        assertNull(odd.operatorTopic());
        assertEquals(context.getString(R.string.push_operator_alert), odd.body(context));
    }

    @Test public void onlyAV5OnceMessageNamesItsSenderAndNeverCarriesContent() throws Exception {
        JSONObject value = new JSONObject()
            .put("v", 5).put("notificationId", "01a19706-45b8-741d-a0d2-3687565a6789")
            .put("kind", "ONCE_MESSAGE_RECEIVED").put("name", "Alex").put("title", "")
            .put("targetType", "").put("digest", false).put("issuedAt", 1000).put("expiresAt", 1300)
            .put("body", "").put("when", "").put("place", "");
        PushActivation active = activation(fixture().getString("activationId"));
        PushPreview named = PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100);
        assertNotNull(named);
        assertTrue(named.isSealedMessage());
        assertFalse(named.isNeutralReference());
        assertEquals(context.getString(R.string.push_once_message, "Alex"), named.body(context));
        assertNull(named.action(context));
        // Anything beyond the sender is refused and never shown.
        for (String field : new String[] {"title", "body", "place", "targetType"}) {
            JSONObject carrying = new JSONObject(value.toString()).put(field, "Never display");
            PushPreview refused = PushPreview.decrypt(active, encrypt(active, carrying), fixtureKey(), 1100);
            assertNotNull(refused);
            assertFalse(refused.isSealedMessage() || refused.isNeutralReference());
            assertEquals(context.getString(R.string.push_notification_body), refused.body(context).split("\n")[0]);
            assertFalse(refused.body(context).contains("Never display"));
        }
        // Below v5 a named once message stays refused and an unnamed one neutral.
        value.put("v", 4);
        PushPreview old = PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100);
        assertFalse(old.isSealedMessage() || old.isNeutralReference());
        value.put("name", "");
        assertTrue(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100).isNeutralReference());
    }

    @Test public void detailedPreviewIsStrictlyVersionedAndNamesWhenAndWhere() throws Exception {
        JSONObject value = new JSONObject()
            .put("v", 3).put("notificationId", "01a19706-45b8-741d-a0d2-3687565a6789")
            .put("kind", "PLAN_CREATED").put("name", "Alex").put("title", "Dinner am See")
            .put("targetType", "PLAN").put("digest", false).put("issuedAt", 1000).put("expiresAt", 1300)
            .put("body", "").put("when", "2035-12-21T18:00:00+00:00").put("place", "Seeblick");
        PushActivation active = activation(fixture().getString("activationId"));
        PushPreview plan = PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100);
        assertNotNull(plan);
        String body = plan.body(context);
        assertTrue(body, body.startsWith("Alex hat den Termin „Dinner am See“ geplant.\n"));
        assertTrue(body, body.contains("2035") && body.endsWith(" · Seeblick"));
        assertEquals(context.getString(R.string.push_view_plan), plan.action(context));
        // A date-only Plan names its calendar day without a time.
        value.put("when", "2035-12-21");
        String day = PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100).body(context);
        assertTrue(day, day.contains("2035") && !day.contains(":"));
        // A start reminder names the Plan, its time and its place.
        value.put("kind", "REMINDER_DUE").put("name", "");
        String due = PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100).body(context);
        assertTrue(due, due.startsWith("Bald geht es los: „Dinner am See“.\n") && due.endsWith(" · Seeblick"));
        // Unknown kinds never show the detail.
        value.put("kind", "FUTURE_REVIEWED_EVENT");
        assertEquals(context.getString(R.string.push_notification_body),
            PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100).body(context));
        value.put("kind", "PLAN_CREATED");
        value.put("place", new String(new char[81]).replace('\0', 'x'));
        assertNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        value.put("place", "See\u202eblick");
        assertNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        value.put("place", "Seeblick").put("when", "tomorrow evening");
        assertNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        value.put("when", "");
        value.remove("place");
        assertNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        // v2 keeps its exact field set: the detail fields are not accepted there.
        value.put("place", "").put("v", 2);
        assertNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        value.remove("place");
        value.remove("when");
        assertNotNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
        // v5 (#2372) is known; the next unknown version is rejected.
        value.put("v", 6).put("when", "").put("place", "");
        assertNull(PushPreview.decrypt(active, encrypt(active, value), fixtureKey(), 1100));
    }

    @Test public void onlyCompleteWishDatePayloadsCanBecomePublicAndTargetTheWishOrPlan() throws Exception {
        JSONObject payload = new JSONObject()
            .put("v", 2).put("notificationId", "01a19706-45b8-741d-a0d2-3687565a6789")
            .put("kind", "WISH_DATE_PROPOSED").put("name", "Alex").put("title", "Stadium tour")
            .put("targetType", "WISH").put("digest", false)
            .put("issuedAt", 1000).put("expiresAt", 1300)
            .put("body", "2035-12-21T14:00:00+01:00");
        PushActivation active = activation(fixture().getString("activationId"));
        Context english = localized("en-US");
        for (String kind : new String[] {"WISH_DATE_PROPOSED", "WISH_DATE_COUNTERED", "WISH_DATE_ACCEPTED"}) {
            boolean accepted = "WISH_DATE_ACCEPTED".equals(kind);
            payload.put("kind", kind).put("targetType", accepted ? "PLAN" : "WISH");
            PushPreview decrypted = PushPreview.decrypt(active, encrypt(active, payload), fixtureKey(), 1100);
            assertNotNull(decrypted);
            WishDatePush preview = WishDatePush.fromFcm(english, decrypted);
            assertNotNull(preview);
            assertTrue(preview.headline.contains("Alex"));
            assertTrue(preview.detail(english).contains("Stadium tour"));
            assertTrue(preview.detail(english).contains("2035"));
            assertEquals(english.getString(accepted ? R.string.push_view_plan : R.string.push_view_wish_date),
                preview.action(english));
        }
        payload.put("targetType", "WISH");
        assertNull(WishDatePush.fromFcm(english, PushPreview.decrypt(active, encrypt(active, payload), fixtureKey(), 1100)));
        payload.put("targetType", "PLAN").put("body", "invalid appointment");
        assertNull(WishDatePush.fromFcm(english, PushPreview.decrypt(active, encrypt(active, payload), fixtureKey(), 1100)));

        JSONObject webPush = new JSONObject().put("kind", "WISH_DATE_PROPOSED")
            .put("headline", "Alex suggested a date").put("title", "Stadium tour")
            .put("appointmentStart", "2035-12-21T14:00:00+01:00");
        assertNotNull(WishDatePush.fromWebPush(webPush));
        webPush.put("kind", "COMMENT_CREATED");
        assertNull(WishDatePush.fromWebPush(webPush));
    }

    private String encrypt(PushActivation active, JSONObject value) throws Exception {
        JWEObject encrypted = new JWEObject(new JWEHeader.Builder(JWEAlgorithm.DIR, EncryptionMethod.A256GCM)
            .type(new JOSEObjectType("eimir-push-preview+jwe")).keyID(active.activationId).build(), new Payload(value.toString()));
        encrypted.encrypt(new DirectEncrypter(fixtureKey()));
        return encrypted.serialize();
    }

    private JSONObject withdrawFixture() throws Exception {
        try (java.io.InputStream input = InstrumentationRegistry.getInstrumentation().getContext()
                .getAssets().open("push-withdraw-v1.json")) {
            return new JSONObject(new String(readAsset(input), StandardCharsets.UTF_8));
        }
    }

    /** #2345: a tray removal sealed by the Python sender opens to exactly its ids. */
    @Test public void pythonWithdrawalDecryptsToItsIds() throws Exception {
        JSONObject fixture = withdrawFixture();
        PushActivation active = activation(fixture.getString("activationId"));
        java.util.Set<String> ids = PushWithdrawal.decrypt(active, fixture.getString("jwe"), fixtureKey(), 1100);
        java.util.Set<String> expected = new java.util.LinkedHashSet<>();
        JSONArray listed = fixture.getJSONArray("notificationIds");
        for (int index = 0; index < listed.length(); index++) expected.add(listed.getString(index));
        assertEquals(expected, ids);
    }

    @Test public void withdrawalRejectsWrongKeyActivationKindExpiryAndBadIds() throws Exception {
        JSONObject fixture = withdrawFixture();
        PushActivation active = activation(fixture.getString("activationId"));
        String compact = fixture.getString("jwe");
        byte[] wrong = fixtureKey();
        wrong[0] ^= 1;
        assertNull(PushWithdrawal.decrypt(active, compact, wrong, 1100));
        assertNull(PushWithdrawal.decrypt(activation("0f94bddd-bede-4676-a343-7202f117fef9"), compact, fixtureKey(), 1100));
        assertNull(PushWithdrawal.decrypt(active, compact, fixtureKey(), 1000 + PushWithdrawal.VALIDITY + 1));
        // A preview envelope is never read as a removal.
        JSONObject preview = fixture();
        assertNull(PushWithdrawal.decrypt(activation(preview.getString("activationId")),
            preview.getJSONArray("cases").getJSONObject(0).getString("jwe"), fixtureKey(), 1100));
        assertNull(PushWithdrawal.ids(new JSONArray()));
        assertNull(PushWithdrawal.ids(new JSONArray().put("3F8A7F84-6A4E-4D43-9A3F-1D2C5B6E7A80")));
        assertNull(PushWithdrawal.ids(new JSONArray().put("not-an-id")));
        JSONArray many = new JSONArray();
        for (int index = 0; index <= PushWithdrawal.MAX_IDS; index++) many.put(java.util.UUID.randomUUID().toString());
        assertNull(PushWithdrawal.ids(many));
    }

    private PushActivation activation(String id) {
        return new PushActivation("17b4a730-e98c-4af3-b19e-5fae9485200c", "https://api.example.invalid", "fcm", id, null);
    }
    private static byte[] readAsset(java.io.InputStream input) throws Exception {
        java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
        byte[] chunk = new byte[512];
        for (int count; (count = input.read(chunk)) != -1;) {
            if (output.size() + count > 524288) throw new IllegalStateException("Fixture exceeds its bound");
            output.write(chunk, 0, count);
        }
        return output.toByteArray();
    }

}
