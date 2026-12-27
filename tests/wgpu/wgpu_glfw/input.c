
// Compiled only in the disposable window test workspace.
void kw_test_tap(GLFWwindow *window) {
    GLFWkeyfun key = glfwSetKeyCallback(window, NULL);
    GLFWmousebuttonfun mouse = glfwSetMouseButtonCallback(window, NULL);
    GLFWscrollfun scroll = glfwSetScrollCallback(window, NULL);
    glfwSetKeyCallback(window, key);
    glfwSetMouseButtonCallback(window, mouse);
    glfwSetScrollCallback(window, scroll);
    key(window, GLFW_KEY_SPACE, 0, GLFW_PRESS, 0);
    key(window, GLFW_KEY_SPACE, 0, GLFW_RELEASE, 0);
    mouse(window, GLFW_MOUSE_BUTTON_LEFT, GLFW_PRESS, 0);
    mouse(window, GLFW_MOUSE_BUTTON_LEFT, GLFW_RELEASE, 0);
    scroll(window, -1, 1);
    scroll(window, 0, 2);
}
void kw_test_show(GLFWwindow *window) { (void)window; }
