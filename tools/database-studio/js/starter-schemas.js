// Starter database schemas for Database Studio. Each entry is a complete
// PostgreSQL DDL script that is parsed into an editable model and project.

export const STARTER_SCHEMAS = [
  {
    id: "ecommerce",
    nameKey: "starter.ecommerce",
    descKey: "starterDesc.ecommerce",
    dialect: "postgres",
    sql: `CREATE TABLE users (
  id INT PRIMARY KEY,
  email VARCHAR(160) NOT NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  created_at TIMESTAMP NOT NULL
);

CREATE TABLE categories (
  id INT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  parent_id INT,
  CONSTRAINT fk_categories_parent FOREIGN KEY (parent_id) REFERENCES categories(id)
);

CREATE TABLE products (
  id INT PRIMARY KEY,
  category_id INT NOT NULL,
  name VARCHAR(160) NOT NULL,
  price DECIMAL(12,2) NOT NULL,
  stock INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories(id)
);

CREATE TABLE orders (
  id INT PRIMARY KEY,
  user_id INT NOT NULL,
  status VARCHAR(24) NOT NULL,
  ordered_at TIMESTAMP NOT NULL,
  CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE order_items (
  order_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL,
  unit_price DECIMAL(12,2) NOT NULL,
  PRIMARY KEY (order_id, product_id),
  CONSTRAINT fk_items_order FOREIGN KEY (order_id) REFERENCES orders(id),
  CONSTRAINT fk_items_product FOREIGN KEY (product_id) REFERENCES products(id)
);`
  },
  {
    id: "blog",
    nameKey: "starter.blog",
    descKey: "starterDesc.blog",
    dialect: "postgres",
    sql: `CREATE TABLE authors (
  id INT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  bio VARCHAR(500)
);

CREATE TABLE posts (
  id INT PRIMARY KEY,
  author_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  slug VARCHAR(200) NOT NULL UNIQUE,
  body VARCHAR(4000) NOT NULL,
  published_at TIMESTAMP,
  CONSTRAINT fk_posts_author FOREIGN KEY (author_id) REFERENCES authors(id)
);

CREATE TABLE comments (
  id INT PRIMARY KEY,
  post_id INT NOT NULL,
  author_name VARCHAR(120) NOT NULL,
  body VARCHAR(1000) NOT NULL,
  created_at TIMESTAMP NOT NULL,
  CONSTRAINT fk_comments_post FOREIGN KEY (post_id) REFERENCES posts(id)
);

CREATE TABLE tags (
  id INT PRIMARY KEY,
  label VARCHAR(60) NOT NULL UNIQUE
);

CREATE TABLE post_tags (
  post_id INT NOT NULL,
  tag_id INT NOT NULL,
  PRIMARY KEY (post_id, tag_id),
  CONSTRAINT fk_post_tags_post FOREIGN KEY (post_id) REFERENCES posts(id),
  CONSTRAINT fk_post_tags_tag FOREIGN KEY (tag_id) REFERENCES tags(id)
);`
  },
  {
    id: "school",
    nameKey: "starter.school",
    descKey: "starterDesc.school",
    dialect: "postgres",
    sql: `CREATE TABLE teachers (
  id INT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  department VARCHAR(80) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE
);

CREATE TABLE students (
  id INT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  birth_date DATE,
  class_name VARCHAR(40) NOT NULL
);

CREATE TABLE courses (
  id INT PRIMARY KEY,
  teacher_id INT NOT NULL,
  title VARCHAR(160) NOT NULL,
  credits INT NOT NULL DEFAULT 3,
  CONSTRAINT fk_courses_teacher FOREIGN KEY (teacher_id) REFERENCES teachers(id)
);

CREATE TABLE enrollments (
  student_id INT NOT NULL,
  course_id INT NOT NULL,
  semester VARCHAR(20) NOT NULL,
  score DECIMAL(4,2),
  PRIMARY KEY (student_id, course_id, semester),
  CONSTRAINT fk_enroll_student FOREIGN KEY (student_id) REFERENCES students(id),
  CONSTRAINT fk_enroll_course FOREIGN KEY (course_id) REFERENCES courses(id)
);`
  },
  {
    id: "hr",
    nameKey: "starter.hr",
    descKey: "starterDesc.hr",
    dialect: "postgres",
    sql: `CREATE TABLE departments (
  id INT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  location VARCHAR(120)
);

CREATE TABLE employees (
  id INT PRIMARY KEY,
  department_id INT NOT NULL,
  manager_id INT,
  full_name VARCHAR(120) NOT NULL,
  hired_on DATE NOT NULL,
  salary DECIMAL(12,2) NOT NULL,
  CONSTRAINT fk_emp_department FOREIGN KEY (department_id) REFERENCES departments(id),
  CONSTRAINT fk_emp_manager FOREIGN KEY (manager_id) REFERENCES employees(id)
);

CREATE TABLE leave_requests (
  id INT PRIMARY KEY,
  employee_id INT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason VARCHAR(300),
  status VARCHAR(20) NOT NULL,
  CONSTRAINT fk_leave_employee FOREIGN KEY (employee_id) REFERENCES employees(id)
);

CREATE TABLE reviews (
  id INT PRIMARY KEY,
  employee_id INT NOT NULL,
  reviewer_id INT NOT NULL,
  period VARCHAR(20) NOT NULL,
  rating INT NOT NULL,
  comment VARCHAR(1000),
  CONSTRAINT fk_review_employee FOREIGN KEY (employee_id) REFERENCES employees(id),
  CONSTRAINT fk_review_reviewer FOREIGN KEY (reviewer_id) REFERENCES employees(id)
);`
  },
  {
    id: "clinic",
    nameKey: "starter.clinic",
    descKey: "starterDesc.clinic",
    dialect: "postgres",
    sql: `CREATE TABLE patients (
  id INT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  birth_date DATE NOT NULL,
  phone VARCHAR(30),
  insurance_no VARCHAR(60)
);

CREATE TABLE doctors (
  id INT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  specialty VARCHAR(100) NOT NULL,
  room_no VARCHAR(20)
);

CREATE TABLE appointments (
  id INT PRIMARY KEY,
  patient_id INT NOT NULL,
  doctor_id INT NOT NULL,
  scheduled_at TIMESTAMP NOT NULL,
  status VARCHAR(20) NOT NULL,
  notes VARCHAR(500),
  CONSTRAINT fk_appt_patient FOREIGN KEY (patient_id) REFERENCES patients(id),
  CONSTRAINT fk_appt_doctor FOREIGN KEY (doctor_id) REFERENCES doctors(id)
);

CREATE TABLE prescriptions (
  id INT PRIMARY KEY,
  appointment_id INT NOT NULL,
  medicine VARCHAR(160) NOT NULL,
  dosage VARCHAR(80) NOT NULL,
  duration_days INT NOT NULL,
  CONSTRAINT fk_presc_appt FOREIGN KEY (appointment_id) REFERENCES appointments(id)
);`
  }
];

export function findStarterSchema(id) {
  return STARTER_SCHEMAS.find((item) => item.id === id) || null;
}
