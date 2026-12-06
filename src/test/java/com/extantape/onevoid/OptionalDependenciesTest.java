package com.extantape.onevoid;

import static org.junit.jupiter.api.Assertions.*;

import java.io.IOException;
import java.io.Reader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.yaml.snakeyaml.Yaml;

/**
 * K1071: every plugin the code looks up by name is declared in paper-plugin.yml, so Paper loads it first when it's
 * there, and each optional one stays required: false, so OneVoid still starts without it. The bot suite covers both
 * cases for LanternGraves (see test/README.md, ONEVOID_LANTERNGRAVES_JAR).
 */
class OptionalDependenciesTest {
    private static final Pattern BY_NAME = Pattern.compile("(?:getPlugin|isPluginEnabled)\\(\"([A-Za-z0-9_.-]+)\"\\)");
    private static final Set<String> OPTIONAL = Set.of("LanternGraves", "Posse");
    /**
     * Read by name but not declared yet. Rewild's keeps register when Rewild enables, whatever the order, and its
     * declaration waits on Rewild's own open work (K1070, K1071).
     */
    private static final Set<String> NOT_YET = Set.of("Rewild");

    static Set<String> readByName() throws IOException {
        Set<String> names = new TreeSet<>();
        try (Stream<Path> files = Files.walk(Path.of("src/main/java"))) {
            for (Path f : (Iterable<Path>) files.filter(p -> p.toString().endsWith(".java"))::iterator) {
                Matcher m = BY_NAME.matcher(Files.readString(f));
                while (m.find()) names.add(m.group(1));
            }
        }
        return names;
    }

    @SuppressWarnings("unchecked")
    static Map<String, Map<String, Object>> declared() throws IOException {
        try (Reader r = Files.newBufferedReader(Path.of("src/main/resources/paper-plugin.yml"))) {
            Map<String, Object> yml = new Yaml().load(r);
            return (Map<String, Map<String, Object>>) ((Map<String, Object>) yml.get("dependencies")).get("server");
        }
    }

    @Test
    void everyPluginReadByNameIsDeclared() throws IOException {
        Set<String> found = readByName();
        assertTrue(found.contains("LanternGraves"), "the scan should find the LanternGraves lookup: " + found);
        Set<String> missing = new TreeSet<>(found);
        missing.removeAll(declared().keySet());
        missing.removeAll(NOT_YET);
        assertEquals(Set.of(), missing, "read by name but not in paper-plugin.yml");
    }

    @Test
    void optionalPluginsLoadFirstAndAreNotRequired() throws IOException {
        Map<String, Map<String, Object>> deps = declared();
        for (String name : OPTIONAL) {
            Map<String, Object> d = deps.get(name);
            assertNotNull(d, name + " isn't declared");
            assertEquals(false, d.get("required"), name + " must stay optional");
            assertEquals("BEFORE", d.get("load"), name + " should load first when present");
        }
    }
}
