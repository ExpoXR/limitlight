package com.expoxr.limitlight.data

import java.util.Base64
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import org.junit.jupiter.api.Test

class ProviderRegistryTest {

    @Test
    fun registryContainsAllSixCloudProvidersWithHttpsLoginAndDocsUrls() {
        val ids = ProviderRegistry.ALL.map { it.id }.toSet()
        assertEquals(setOf("openrouter", "claude", "codex", "copilot", "cursor", "gemini"), ids)
        for (spec in ProviderRegistry.ALL) {
            assertTrue(spec.loginUrl.startsWith("https://"), "${spec.id} loginUrl must be https")
            assertTrue(spec.docsUrl.startsWith("https://"), "${spec.id} docsUrl must be https")
            assertTrue(spec.minPollSec >= 60, "${spec.id} minPollSec must be >= 60s")
        }
    }

    @Test
    fun validatesProviderCredentialsStrictly() {
        val orSpec = ProviderRegistry.byId.getValue("openrouter")
        assertNotNull(orSpec.validateInput("bad-key"))
        assertNull(orSpec.validateInput("sk-or-v1-1234567890abcdefghij12345"))

        val cpSpec = ProviderRegistry.byId.getValue("copilot")
        assertNotNull(cpSpec.validateInput("not-a-gh-token"))
        assertNull(cpSpec.validateInput("ghp_1234567890abcdefghij1234567890"))

        val cursorSpec = ProviderRegistry.byId.getValue("cursor")
        assertNotNull(cursorSpec.validateInput("not-a-jwt"))
        val payload = Base64.getUrlEncoder().withoutPadding()
            .encodeToString("""{"sub":"auth0|u123"}""".toByteArray())
        assertNull(cursorSpec.validateInput("eyJhbGciOiJub25lIn0.$payload.sig"))
        assertNull(cursorSpec.validateInput("u123::some_token_value"))

        val claudeSpec = ProviderRegistry.byId.getValue("claude")
        assertNull(claudeSpec.validateInput("""{"claudeAiOauth":{"accessToken":"sk-ant-oat01-1234567890abcdef"}}"""))
        assertNotNull(claudeSpec.validateInput("   "))
    }
}
