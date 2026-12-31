import java.io.IOException;
import java.io.InputStreamReader;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.jar.JarFile;
import java.util.zip.ZipInputStream;
import javax.tools.JavaFileObject;
import javax.tools.SimpleJavaFileObject;
import javax.tools.ToolProvider;

import com.google.gson.GsonBuilder;
import com.sun.source.tree.ClassTree;
import com.sun.source.tree.MethodTree;
import com.sun.source.util.JavacTask;
import com.sun.source.util.TreeScanner;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.Type;
import org.objectweb.asm.tree.AnnotationNode;
import org.objectweb.asm.tree.ClassNode;

class FabricIndex {
    record Archive(String id, String file, String nested, String source) {}
    record Member(String name, String descriptor, int access, String signature, String side,
                  List<String> parameters, List<String> exceptions) {}
    record Declaration(String module, String name, int access, String signature, String side,
                       String parent, List<String> interfaces, List<Member> members) {}

    /** Read the physical environment marker without loading game classes.
     * @param annotations Runtime annotations on a class, field or method.
     * @return The explicit environment, or null for an unmarked declaration.
     */
    static String side(List<AnnotationNode> annotations) {
        if (annotations != null)
            for (var annotation : annotations)
                if (annotation.desc.equals("Lnet/fabricmc/api/Environment;"))
                    return ((String[]) annotation.values.get(1))[1];
        return null;
    }

    /** Collect parameter names omitted from Fabric's compiled callback interfaces.
     * @param source Matching local sources JAR, absent for binary-only modules.
     * @return Names by binary owner, method and arity, empty on ambiguous overloads.
     * @throws IOException If the source archive cannot be parsed.
     */
    static Map<String, List<String>> parameterNames(String source) throws IOException {
        Map<String, List<String>> names = new HashMap<>();
        if (source == null) return names;
        var files = new ArrayList<JavaFileObject>();
        try (var jar = new JarFile(source)) {
            for (var entry : jar.stream().filter(e -> e.getName().endsWith(".java")).toList()) {
                if (!entry.getName().contains("/api/")) continue;
                var text = new String(jar.getInputStream(entry).readAllBytes(), StandardCharsets.UTF_8);
                files.add(new SimpleJavaFileObject(URI.create("string:///" + entry.getName()), JavaFileObject.Kind.SOURCE) {
                    /** Provide the decoded source to the parser.
                     * @param ignoreEncodingErrors Unused because UTF-8 was decoded at ingestion.
                     * @return The source of this compilation unit.
                     */
                    @Override public CharSequence getCharContent(boolean ignoreEncodingErrors) { return text; }
                });
            }
        }
        if (files.isEmpty()) return names;
        var compiler = ToolProvider.getSystemJavaCompiler();
        try (var manager = compiler.getStandardFileManager(null, null, StandardCharsets.UTF_8)) {
            var task = (JavacTask) compiler.getTask(null, manager, null, List.of("-proc:none"), null, files);
            for (var unit : task.parse()) {
                new TreeScanner<Void, String>() {
                    /** Descend into declared types only.
                     * @param tree Source type.
                     * @param prefix Package or enclosing binary name.
                     * @return No result.
                     */
                    @Override public Void visitClass(ClassTree tree, String prefix) {
                        return super.visitClass(tree, prefix + tree.getSimpleName() + "$");
                    }
                    /** Keep only unambiguous source names, without inspecting method bodies.
                     * @param tree Method declaration.
                     * @param prefix Enclosing binary name with a trailing separator.
                     * @return No result.
                     */
                    @Override public Void visitMethod(MethodTree tree, String prefix) {
                        var args = tree.getParameters().stream().map(p -> p.getName().toString()).toList();
                        if (!args.isEmpty()) names.merge(prefix + tree.getName() + "/" + args.size(),
                            args, (a, b) -> a.equals(b) ? a : List.of());
                        return null;
                    }
                }.scan(unit, unit.getPackageName().toString().replace('.', '/') + "/");
            }
        }
        return names;
    }

    /** Extract declarations in bytecode order, including bridge methods and nested visibility.
     * @param module Artifact containing this class.
     * @param bytes One JVM class file.
     * @param names Optional source parameter index.
     * @return The class header, fields and methods without implementation code.
     */
    static Declaration inspect(String module, byte[] bytes, Map<String, List<String>> names) {
        var node = new ClassNode();
        new ClassReader(bytes).accept(node, ClassReader.SKIP_CODE | ClassReader.SKIP_FRAMES);
        int access = node.access;
        for (var inner : node.innerClasses)
            if (inner.name.equals(node.name)) access = inner.access | (access & (Opcodes.ACC_RECORD | Opcodes.ACC_DEPRECATED));
        var members = new ArrayList<Member>();
        for (var field : node.fields)
            members.add(new Member(field.name, field.desc, field.access, field.signature,
                side(field.visibleAnnotations), null, null));
        for (var method : node.methods) {
            int arity = Type.getArgumentCount(method.desc);
            var params = method.parameters != null && method.parameters.size() == arity
                ? method.parameters.stream().map(p -> p.name).toList()
                : names.get(node.name + "$" + method.name + "/" + arity);
            members.add(new Member(method.name, method.desc, method.access, method.signature,
                side(method.visibleAnnotations), params == null || params.isEmpty() ? null : params,
                method.exceptions.isEmpty() ? null : method.exceptions));
        }
        return new Declaration(module, node.name, access, node.signature, side(node.visibleAnnotations),
            node.superName, node.interfaces, members);
    }

    /** Stream each effective Java 21 class once as JSON lines.
     * @param args Unused. Standard input supplies archives with optional nested JAR and sources paths.
     * @throws IOException If a required artifact cannot be read. No return value.
     */
    public static void main(String[] args) throws IOException {
        var json = new GsonBuilder().disableHtmlEscaping().create();
        var archives = json.fromJson(new InputStreamReader(System.in, StandardCharsets.UTF_8), Archive[].class);
        for (var archive : archives) {
            var names = parameterNames(archive.source);
            try (var jar = new JarFile(Path.of(archive.file).toFile(), false, JarFile.OPEN_READ, Runtime.Version.parse("21"))) {
                if (archive.nested == null) {
                    for (var entry : jar.versionedStream().filter(e -> e.getName().endsWith(".class")).toList())
                        System.out.println(json.toJson(inspect(archive.id, jar.getInputStream(entry).readAllBytes(), names)));
                } else {
                    try (var stream = new ZipInputStream(jar.getInputStream(jar.getJarEntry(archive.nested)))) {
                        for (var entry = stream.getNextEntry(); entry != null; entry = stream.getNextEntry())
                            if (entry.getName().endsWith(".class"))
                                System.out.println(json.toJson(inspect(archive.id, stream.readAllBytes(), names)));
                    }
                }
            }
        }
    }
}
