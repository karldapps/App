<?php
/**
 * Skills: named, per-site instruction blocks the admin can add, toggle and
 * remove. Enabled skills are injected into the system prompt, letting each
 * site customize how its ask box behaves without editing code.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class CAB_Skills {

	public function __construct() {
		add_action( 'admin_menu', array( $this, 'add_menu' ) );
		add_action( 'admin_post_cab_save_skill', array( $this, 'handle_save' ) );
		add_action( 'admin_post_cab_delete_skill', array( $this, 'handle_delete' ) );
		add_action( 'admin_post_cab_toggle_skill', array( $this, 'handle_toggle' ) );
	}

	public function add_menu() {
		add_submenu_page(
			'claude-askbox',
			__( 'Skills', 'claude-askbox' ),
			__( 'Skills', 'claude-askbox' ),
			'manage_options',
			'claude-askbox-skills',
			array( $this, 'render_page' )
		);
	}

	public static function get_skills() {
		$skills = get_option( 'cab_skills', array() );
		return is_array( $skills ) ? $skills : array();
	}

	public function handle_save() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'Insufficient permissions.', 'claude-askbox' ) );
		}
		check_admin_referer( 'cab_save_skill' );

		$id           = isset( $_POST['skill_id'] ) ? sanitize_key( wp_unslash( $_POST['skill_id'] ) ) : '';
		$name         = isset( $_POST['skill_name'] ) ? sanitize_text_field( wp_unslash( $_POST['skill_name'] ) ) : '';
		$instructions = isset( $_POST['skill_instructions'] ) ? sanitize_textarea_field( wp_unslash( $_POST['skill_instructions'] ) ) : '';

		if ( '' !== $name && '' !== $instructions ) {
			$skills = self::get_skills();
			if ( '' === $id || ! isset( $skills[ $id ] ) ) {
				$id = 'skill_' . wp_generate_password( 8, false, false );
			}
			$skills[ $id ] = array(
				'name'         => $name,
				'instructions' => $instructions,
				'enabled'      => isset( $skills[ $id ]['enabled'] ) ? (bool) $skills[ $id ]['enabled'] : true,
			);
			update_option( 'cab_skills', $skills );
		}

		wp_safe_redirect( admin_url( 'admin.php?page=claude-askbox-skills' ) );
		exit;
	}

	public function handle_delete() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'Insufficient permissions.', 'claude-askbox' ) );
		}
		$id = isset( $_GET['skill_id'] ) ? sanitize_key( wp_unslash( $_GET['skill_id'] ) ) : '';
		check_admin_referer( 'cab_delete_skill_' . $id );

		$skills = self::get_skills();
		unset( $skills[ $id ] );
		update_option( 'cab_skills', $skills );

		wp_safe_redirect( admin_url( 'admin.php?page=claude-askbox-skills' ) );
		exit;
	}

	public function handle_toggle() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'Insufficient permissions.', 'claude-askbox' ) );
		}
		$id = isset( $_GET['skill_id'] ) ? sanitize_key( wp_unslash( $_GET['skill_id'] ) ) : '';
		check_admin_referer( 'cab_toggle_skill_' . $id );

		$skills = self::get_skills();
		if ( isset( $skills[ $id ] ) ) {
			$skills[ $id ]['enabled'] = empty( $skills[ $id ]['enabled'] );
			update_option( 'cab_skills', $skills );
		}

		wp_safe_redirect( admin_url( 'admin.php?page=claude-askbox-skills' ) );
		exit;
	}

	public function render_page() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}

		$skills  = self::get_skills();
		$editing = null;
		$edit_id = '';
		if ( isset( $_GET['edit'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
			$edit_id = sanitize_key( wp_unslash( $_GET['edit'] ) ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended
			$editing = isset( $skills[ $edit_id ] ) ? $skills[ $edit_id ] : null;
		}
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'Skills', 'claude-askbox' ); ?></h1>
			<p><?php esc_html_e( 'Skills are instruction blocks unique to this site. Enabled skills are given to the AI on every question, shaping how it answers.', 'claude-askbox' ); ?></p>

			<table class="widefat striped" style="max-width:900px;">
				<thead>
					<tr>
						<th><?php esc_html_e( 'Skill', 'claude-askbox' ); ?></th>
						<th><?php esc_html_e( 'Instructions', 'claude-askbox' ); ?></th>
						<th><?php esc_html_e( 'Status', 'claude-askbox' ); ?></th>
						<th><?php esc_html_e( 'Actions', 'claude-askbox' ); ?></th>
					</tr>
				</thead>
				<tbody>
				<?php if ( ! $skills ) : ?>
					<tr><td colspan="4"><?php esc_html_e( 'No skills yet — add your first one below.', 'claude-askbox' ); ?></td></tr>
				<?php else : ?>
					<?php foreach ( $skills as $id => $skill ) : ?>
						<tr>
							<td><strong><?php echo esc_html( $skill['name'] ); ?></strong></td>
							<td><?php echo esc_html( wp_trim_words( $skill['instructions'], 20 ) ); ?></td>
							<td>
								<?php echo ! empty( $skill['enabled'] )
									? '<span style="color:green;">' . esc_html__( 'Enabled', 'claude-askbox' ) . '</span>'
									: '<span style="color:#999;">' . esc_html__( 'Disabled', 'claude-askbox' ) . '</span>'; ?>
							</td>
							<td>
								<a href="<?php echo esc_url( admin_url( 'admin.php?page=claude-askbox-skills&edit=' . $id ) ); ?>"><?php esc_html_e( 'Edit', 'claude-askbox' ); ?></a> |
								<a href="<?php echo esc_url( wp_nonce_url( admin_url( 'admin-post.php?action=cab_toggle_skill&skill_id=' . $id ), 'cab_toggle_skill_' . $id ) ); ?>">
									<?php echo ! empty( $skill['enabled'] ) ? esc_html__( 'Disable', 'claude-askbox' ) : esc_html__( 'Enable', 'claude-askbox' ); ?>
								</a> |
								<a href="<?php echo esc_url( wp_nonce_url( admin_url( 'admin-post.php?action=cab_delete_skill&skill_id=' . $id ), 'cab_delete_skill_' . $id ) ); ?>"
									onclick="return confirm('<?php echo esc_js( __( 'Delete this skill?', 'claude-askbox' ) ); ?>');"
									style="color:#b32d2e;"><?php esc_html_e( 'Delete', 'claude-askbox' ); ?></a>
							</td>
						</tr>
					<?php endforeach; ?>
				<?php endif; ?>
				</tbody>
			</table>

			<h2><?php echo $editing ? esc_html__( 'Edit skill', 'claude-askbox' ) : esc_html__( 'Add a skill', 'claude-askbox' ); ?></h2>
			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" style="max-width:900px;">
				<input type="hidden" name="action" value="cab_save_skill" />
				<input type="hidden" name="skill_id" value="<?php echo esc_attr( $editing ? $edit_id : '' ); ?>" />
				<?php wp_nonce_field( 'cab_save_skill' ); ?>
				<table class="form-table" role="presentation">
					<tr>
						<th scope="row"><label for="cab_skill_name"><?php esc_html_e( 'Skill name', 'claude-askbox' ); ?></label></th>
						<td>
							<input type="text" id="cab_skill_name" name="skill_name" class="regular-text" required
								value="<?php echo esc_attr( $editing ? $editing['name'] : '' ); ?>"
								placeholder="<?php esc_attr_e( 'e.g. Lead capture', 'claude-askbox' ); ?>" />
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="cab_skill_instructions"><?php esc_html_e( 'Instructions', 'claude-askbox' ); ?></label></th>
						<td>
							<textarea id="cab_skill_instructions" name="skill_instructions" rows="6" class="large-text" required
								placeholder="<?php esc_attr_e( 'e.g. Whenever the visitor shows buying intent, invite them to book a free consultation via the Contact page and mention the response time is under 24 hours.', 'claude-askbox' ); ?>"><?php echo esc_textarea( $editing ? $editing['instructions'] : '' ); ?></textarea>
						</td>
					</tr>
				</table>
				<?php submit_button( $editing ? __( 'Update skill', 'claude-askbox' ) : __( 'Add skill', 'claude-askbox' ) ); ?>
			</form>
		</div>
		<?php
	}

	/**
	 * Enabled skills rendered for the system prompt.
	 */
	public static function get_skills_text() {
		$sections = array();
		foreach ( self::get_skills() as $skill ) {
			if ( empty( $skill['enabled'] ) ) {
				continue;
			}
			$sections[] = '### ' . $skill['name'] . "\n" . $skill['instructions'];
		}
		return implode( "\n\n", $sections );
	}
}
